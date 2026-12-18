import { Injectable } from '@nestjs/common';
import type { AlertMessage, VitalsMessage } from '@starter/contracts';
import { PrismaService } from '../database/prisma.service.js';
import type { Alarm } from '../generated/prisma/client.js';
import type { SequenceVerdict } from './sequence-tracker.js';

export interface VitalsPersistInput {
  message: VitalsMessage;
  verdict: SequenceVerdict;
  epoch: number;
  receivedAt: Date;
}

export interface VitalsPersistResult {
  inserted: boolean;
}

export interface AlertPersistInput {
  message: AlertMessage;
  receivedAt: Date;
}

export interface AlertPersistResult {
  action: 'raised' | 'cleared' | 'duplicate';
  /** true when a cleared message arrived without a known raised alarm */
  lateClear: boolean;
  alarm: Alarm;
  /** stale active alarms closed because a new monitor alert replaced them */
  replacedAlarms: Alarm[];
}

/**
 * Persists parsed MQTT messages in PostgreSQL.
 *
 * Idempotence strategy:
 * - measurements: unique (deviceId, sequence) + createMany(skipDuplicates)
 * - alarms: alertId is the primary key and transitions are applied once
 * Monitor metadata and measurement/event writes happen in one transaction so
 * sequence checkpoints can never run ahead of the stored rows.
 */
@Injectable()
export class IngestionStore {
  constructor(private readonly prisma: PrismaService) {}

  async persistVitals(input: VitalsPersistInput): Promise<VitalsPersistResult> {
    const { message, verdict, epoch, receivedAt } = input;
    const timestamp = new Date(message.timestamp);
    const advances =
      verdict.kind === 'first' ||
      verdict.kind === 'in-order' ||
      verdict.kind === 'gap' ||
      verdict.kind === 'reset';

    return this.prisma.$transaction(async (tx) => {
      await tx.monitor.upsert({
        where: { deviceId: message.deviceId },
        create: {
          deviceId: message.deviceId,
          patientId: message.patientId,
          scenario: message.scenario,
          lastSequence: advances ? message.sequence : null,
          streamEpoch: epoch,
          lastReceivedAt: advances ? receivedAt : null,
          lastMeasurementAt: advances ? timestamp : null,
        },
        update: advances
          ? {
              patientId: message.patientId,
              scenario: message.scenario,
              lastSequence: message.sequence,
              streamEpoch: epoch,
              lastReceivedAt: receivedAt,
              lastMeasurementAt: timestamp,
            }
          : { patientId: message.patientId },
      });

      const inserted = await tx.measurement.createMany({
        data: [
          {
            deviceId: message.deviceId,
            sequence: message.sequence,
            streamEpoch: epoch,
            timestamp,
            scenario: message.scenario,
            spo2: message.spo2?.value ?? null,
            temperature: message.temperature?.value ?? null,
          },
        ],
        skipDuplicates: true,
      });

      if (verdict.kind === 'gap') {
        await tx.eventLog.create({
          data: {
            deviceId: message.deviceId,
            timestamp,
            kind: 'sequence_gap',
            payload: {
              previousSequence: verdict.previousSequence,
              receivedSequence: verdict.receivedSequence,
              missing: verdict.missing,
            },
          },
        });
      } else if (verdict.kind === 'reset') {
        await tx.eventLog.create({
          data: {
            deviceId: message.deviceId,
            timestamp,
            kind: 'sequence_reset',
            payload: {
              previousLastSequence: verdict.previousLastSequence,
              receivedSequence: verdict.receivedSequence,
              previousEpoch: epoch - 1,
              epoch,
            },
          },
        });
      }

      return { inserted: inserted.count > 0 };
    });
  }

  async persistAlert(input: AlertPersistInput): Promise<AlertPersistResult> {
    const { message } = input;
    const timestamp = new Date(message.timestamp);

    return this.prisma.$transaction(async (tx) => {
      // An alarm can be the first message seen for a monitor (e.g. after a restart).
      await tx.monitor.upsert({
        where: { deviceId: message.deviceId },
        create: { deviceId: message.deviceId, patientId: message.patientId },
        update: { patientId: message.patientId },
      });

      if (message.type === 'threshold' && message.operator && message.threshold !== undefined) {
        await tx.threshold.upsert({
          where: {
            deviceId_parameter_operator: {
              deviceId: message.deviceId,
              parameter: message.parameter,
              operator: message.operator,
            },
          },
          create: {
            deviceId: message.deviceId,
            parameter: message.parameter,
            operator: message.operator,
            value: message.threshold,
          },
          update: { value: message.threshold },
        });
      }

      const existing = await tx.alarm.findUnique({ where: { alertId: message.alertId } });
      const operator = message.operator ?? null;

      if (message.state === 'raised') {
        if (existing) {
          return { action: 'duplicate' as const, lateClear: false, alarm: existing, replacedAlarms: [] };
        }

        // A sync-seeded alarm or a missed clear may leave an active alarm for
        // the same threshold while the simulator raises a new alertId.
        const conflicting = await tx.alarm.findMany({
          where: {
            deviceId: message.deviceId,
            type: message.type,
            parameter: message.parameter,
            operator,
            clearedAt: null,
            alertId: { not: message.alertId },
          },
        });
        const replacedAlarms: Alarm[] = [];
        for (const conflict of conflicting) {
          const closed = await tx.alarm.update({
            where: { alertId: conflict.alertId },
            data: { clearedAt: timestamp, lastEventAt: timestamp },
          });
          await tx.eventLog.create({
            data: {
              deviceId: message.deviceId,
              timestamp,
              kind: 'alarm_cleared',
              payload: {
                alertId: conflict.alertId,
                reason: 'superseded_by_monitor_alert',
                replacedBy: message.alertId,
              },
            },
          });
          replacedAlarms.push(closed);
        }

        const created = await tx.alarm.create({
          data: {
            alertId: message.alertId,
            deviceId: message.deviceId,
            patientId: message.patientId,
            type: message.type,
            severity: message.severity,
            parameter: message.parameter,
            operator,
            threshold: message.threshold ?? null,
            message: message.message,
            raisedAt: timestamp,
            raisedValue: message.value,
            lastEventAt: timestamp,
          },
        });
        await tx.eventLog.create({
          data: {
            deviceId: message.deviceId,
            timestamp,
            kind: 'alarm_raised',
            payload: {
              alertId: message.alertId,
              type: message.type,
              severity: message.severity,
              parameter: message.parameter,
              threshold: message.threshold ?? null,
              value: message.value,
              message: message.message,
            },
          },
        });
        return { action: 'raised' as const, lateClear: false, alarm: created, replacedAlarms };
      }

      // state === 'cleared'
      if (existing) {
        if (existing.clearedAt) {
          return { action: 'duplicate' as const, lateClear: false, alarm: existing, replacedAlarms: [] };
        }
        const updated = await tx.alarm.update({
          where: { alertId: message.alertId },
          data: {
            clearedAt: timestamp,
            clearedValue: message.value,
            lastEventAt: timestamp,
          },
        });
        await tx.eventLog.create({
          data: {
            deviceId: message.deviceId,
            timestamp,
            kind: 'alarm_cleared',
            payload: {
              alertId: message.alertId,
              type: existing.type,
              severity: existing.severity,
              parameter: existing.parameter,
              value: message.value,
              message: message.message,
            },
          },
        });
        return { action: 'cleared' as const, lateClear: false, alarm: updated, replacedAlarms: [] };
      }

      // The raised message may have been replaced by a sync-seeded alarm: close
      // the matching active alarm instead of leaving it dangling.
      const activeMatches = await tx.alarm.findMany({
        where: {
          deviceId: message.deviceId,
          type: message.type,
          parameter: message.parameter,
          operator,
          clearedAt: null,
        },
      });
      if (activeMatches.length > 0) {
        const target = activeMatches[0];
        const updated = await tx.alarm.update({
          where: { alertId: target.alertId },
          data: { clearedAt: timestamp, clearedValue: message.value, lastEventAt: timestamp },
        });
        await tx.eventLog.create({
          data: {
            deviceId: message.deviceId,
            timestamp,
            kind: 'alarm_cleared',
            payload: {
              alertId: target.alertId,
              simulatorAlertId: message.alertId,
              type: target.type,
              severity: target.severity,
              parameter: target.parameter,
              value: message.value,
              message: message.message,
              matchedExistingAlarm: true,
            },
          },
        });
        return { action: 'cleared' as const, lateClear: false, alarm: updated, replacedAlarms: [] };
      }

      // Defensive: store the alarm even if its raised message was never seen.
      const created = await tx.alarm.create({
        data: {
          alertId: message.alertId,
          deviceId: message.deviceId,
          patientId: message.patientId,
          type: message.type,
          severity: message.severity,
          parameter: message.parameter,
          operator,
          threshold: message.threshold ?? null,
          message: message.message,
          raisedAt: timestamp,
          raisedValue: null,
          clearedAt: timestamp,
          clearedValue: message.value,
          lastEventAt: timestamp,
        },
      });
      await tx.eventLog.create({
        data: {
          deviceId: message.deviceId,
          timestamp,
          kind: 'alarm_cleared',
          payload: {
            alertId: message.alertId,
            type: message.type,
            severity: message.severity,
            parameter: message.parameter,
            value: message.value,
            message: message.message,
            raisedMessageMissing: true,
          },
        },
      });
      return { action: 'cleared' as const, lateClear: true, alarm: created, replacedAlarms: [] };
    });
  }
}
