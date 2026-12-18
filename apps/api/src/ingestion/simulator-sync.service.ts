import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PARAMETERS, type Parameter } from '@starter/contracts';
import { toAlarmView } from '../alarms/alarm-view.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Alarm } from '../generated/prisma/client.js';
import { RealtimeService } from '../realtime/realtime.service.js';

interface SimulatorThreshold {
  parameter: Parameter;
  operator: 'lt' | 'gt';
  value: number;
}

interface SimulatorMonitorStatus {
  deviceId: string;
  patientId: string;
  running: boolean;
  scenario: string;
  enabled: { spo2: boolean; temperature: boolean };
  thresholds: SimulatorThreshold[];
  activeAlarms: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isParameter(value: unknown): value is Parameter {
  return typeof value === 'string' && (PARAMETERS as readonly string[]).includes(value);
}

function parseThreshold(value: unknown): SimulatorThreshold | null {
  if (!isRecord(value) || !isParameter(value['parameter'])) {
    return null;
  }
  const operator = value['operator'];
  if (operator !== 'lt' && operator !== 'gt') {
    return null;
  }
  const thresholdValue = value['value'];
  if (typeof thresholdValue !== 'number' || !Number.isFinite(thresholdValue)) {
    return null;
  }
  return { parameter: value['parameter'], operator, value: thresholdValue };
}

function parseStatus(value: unknown): SimulatorMonitorStatus | null {
  if (!isRecord(value)) {
    return null;
  }
  const deviceId = value['deviceId'];
  const patientId = value['patientId'];
  if (typeof deviceId !== 'string' || deviceId.length === 0 || typeof patientId !== 'string' || patientId.length === 0) {
    return null;
  }
  const enabled = isRecord(value['enabled']) ? value['enabled'] : {};
  const thresholds = Array.isArray(value['thresholds'])
    ? value['thresholds'].map(parseThreshold).filter((item): item is SimulatorThreshold => item !== null)
    : [];
  const activeAlarms = Array.isArray(value['activeAlarms'])
    ? value['activeAlarms'].filter((item): item is string => typeof item === 'string')
    : [];
  return {
    deviceId,
    patientId,
    running: value['running'] !== false,
    scenario: typeof value['scenario'] === 'string' ? value['scenario'] : 'normal',
    enabled: {
      spo2: enabled['spo2'] !== false,
      temperature: enabled['temperature'] !== false,
    },
    thresholds,
    activeAlarms,
  };
}

interface ParsedAlarmKey {
  parameter: Parameter;
  type: 'threshold' | 'technical';
  operator: 'lt' | 'gt' | null;
}

function parseAlarmKey(key: string): ParsedAlarmKey | null {
  const [parameter, second] = key.split(':');
  if (!isParameter(parameter) || !second) {
    return null;
  }
  if (second === 'technical') {
    return { parameter, type: 'technical', operator: null };
  }
  if (second === 'lt' || second === 'gt') {
    return { parameter, type: 'threshold', operator: second };
  }
  return null;
}

function alarmKey(alarm: Pick<Alarm, 'parameter' | 'type' | 'operator'>): string {
  return alarm.type === 'technical' ? `${alarm.parameter}:technical` : `${alarm.parameter}:${alarm.operator ?? ''}`;
}

/**
 * Reconciles the database with the simulator's HTTP status endpoint
 * (GET /monitors). MQTT alerts are only published at raise/clear time (not
 * retained), so alarms that were already active before the API started would
 * otherwise be invisible. The same sync closes stale alarms after a simulator
 * restart.
 */
@Injectable()
export class SimulatorSyncService {
  private readonly logger = new Logger(SimulatorSyncService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async sync(): Promise<void> {
    const baseUrl = (this.config.get<string>('SIMULATOR_HTTP_URL') ?? 'http://localhost:8080').replace(/\/+$/, '');
    let payload: unknown;
    try {
      const response = await fetch(`${baseUrl}/monitors`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(3_000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      payload = (await response.json()) as unknown;
    } catch (error) {
      this.logger.warn(
        `Simulator state sync skipped (${baseUrl}/monitors unreachable): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }

    if (!Array.isArray(payload)) {
      this.logger.warn('Simulator state sync skipped: unexpected /monitors response shape');
      return;
    }
    const statuses = payload
      .map(parseStatus)
      .filter((status): status is SimulatorMonitorStatus => status !== null);
    if (statuses.length === 0) {
      return;
    }

    const latestByDevice = new Map<string, { spo2: number | null; temperature: number | null }>();
    for (const status of statuses) {
      const latest = await this.prisma.measurement.findFirst({
        where: { deviceId: status.deviceId },
        orderBy: { id: 'desc' },
        select: { spo2: true, temperature: true },
      });
      latestByDevice.set(status.deviceId, { spo2: latest?.spo2 ?? null, temperature: latest?.temperature ?? null });
    }

    const now = new Date();
    const { created, closed } = await this.prisma.$transaction(async (tx) => {
      const createdAlarms: Alarm[] = [];
      const closedAlarms: Alarm[] = [];

      for (const status of statuses) {
        await tx.monitor.upsert({
          where: { deviceId: status.deviceId },
          create: {
            deviceId: status.deviceId,
            patientId: status.patientId,
            scenario: status.scenario,
            running: status.running,
            spo2Enabled: status.enabled.spo2,
            temperatureEnabled: status.enabled.temperature,
          },
          update: {
            patientId: status.patientId,
            scenario: status.scenario,
            running: status.running,
            spo2Enabled: status.enabled.spo2,
            temperatureEnabled: status.enabled.temperature,
          },
        });

        await tx.threshold.deleteMany({ where: { deviceId: status.deviceId } });
        if (status.thresholds.length > 0) {
          await tx.threshold.createMany({
            data: status.thresholds.map((threshold) => ({
              deviceId: status.deviceId,
              parameter: threshold.parameter,
              operator: threshold.operator,
              value: threshold.value,
            })),
          });
        }

        const simulatorKeys = new Set(status.activeAlarms);
        const existingActive = await tx.alarm.findMany({
          where: { deviceId: status.deviceId, clearedAt: null },
          orderBy: { raisedAt: 'asc' },
        });
        // Keep the real monitor alarm over a sync-seeded one when both exist.
        existingActive.sort(
          (first, second) =>
            Number(first.alertId.startsWith('simulator:')) - Number(second.alertId.startsWith('simulator:')),
        );
        const matchedKeys = new Set<string>();

        for (const alarm of existingActive) {
          const key = alarmKey(alarm);
          if (simulatorKeys.has(key) && !matchedKeys.has(key)) {
            matchedKeys.add(key);
            continue;
          }
          const reason = simulatorKeys.has(key) ? 'duplicate_active_alarm' : 'simulator_sync';
          const updated = await tx.alarm.update({
            where: { alertId: alarm.alertId },
            data: { clearedAt: now, lastEventAt: now },
          });
          await tx.eventLog.create({
            data: {
              deviceId: status.deviceId,
              timestamp: now,
              kind: 'alarm_cleared',
              payload: { alertId: alarm.alertId, reason },
            },
          });
          closedAlarms.push(updated);
        }

        for (const key of simulatorKeys) {
          if (matchedKeys.has(key)) {
            continue;
          }
          const parsed = parseAlarmKey(key);
          if (!parsed) {
            this.logger.warn(`Simulator sync: ignoring unknown active alarm key "${key}" on ${status.deviceId}`);
            continue;
          }

          const latest = latestByDevice.get(status.deviceId);
          const latestValue = parsed.parameter === 'spo2' ? latest?.spo2 ?? null : latest?.temperature ?? null;
          const thresholdEntry = status.thresholds.find(
            (threshold) => threshold.parameter === parsed.parameter && threshold.operator === parsed.operator,
          );
          const unit = parsed.parameter === 'spo2' ? '%' : ' °C';
          const label = parsed.parameter === 'spo2' ? 'SpO2' : 'Temperature';
          const valueLabel = latestValue === null ? '--' : String(latestValue).replace('.', ',');
          const message =
            parsed.type === 'technical'
              ? parsed.parameter === 'spo2'
                ? 'Capteur SpO2 débranché'
                : 'Capteur température débranché'
              : `${label} ${valueLabel}${unit} ${parsed.operator === 'gt' ? '>' : '<'} ${thresholdEntry?.value ?? '?'}${unit}`;

          const alarm = await tx.alarm.create({
            data: {
              alertId: `simulator:${status.deviceId}:${key}:${now.getTime()}`,
              deviceId: status.deviceId,
              patientId: status.patientId,
              type: parsed.type,
              severity: parsed.type === 'technical' ? 'warning' : 'critical',
              parameter: parsed.parameter,
              operator: parsed.operator,
              threshold: thresholdEntry?.value ?? null,
              message,
              raisedAt: now,
              raisedValue: parsed.type === 'technical' ? null : latestValue,
              lastEventAt: now,
            },
          });
          await tx.eventLog.create({
            data: {
              deviceId: status.deviceId,
              timestamp: now,
              kind: 'alarm_raised',
              payload: {
                alertId: alarm.alertId,
                type: alarm.type,
                severity: alarm.severity,
                parameter: alarm.parameter,
                operator: alarm.operator,
                threshold: alarm.threshold,
                value: alarm.raisedValue,
                message: alarm.message,
                source: 'simulator_sync',
              },
            },
          });
          createdAlarms.push(alarm);
          matchedKeys.add(key);
        }
      }

      return { created: createdAlarms, closed: closedAlarms };
    });

    for (const alarm of closed) {
      this.realtime.publish('alarm', { action: 'cleared', alarm: toAlarmView(alarm) });
    }
    for (const alarm of created) {
      this.realtime.publish('alarm', { action: 'raised', alarm: toAlarmView(alarm) });
    }

    if (created.length > 0 || closed.length > 0 || statuses.length > 0) {
      this.logger.log(
        `Simulator state synced for ${statuses.length} monitor(s): ${created.length} active alarm(s) adopted, ${closed.length} stale alarm(s) closed`,
      );
    }
  }
}
