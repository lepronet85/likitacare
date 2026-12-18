import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Command } from '@starter/contracts';
import { toAlarmView, type AlarmView } from '../alarms/alarm-view.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Alarm } from '../generated/prisma/client.js';
import { MqttIngestionService } from '../ingestion/mqtt-ingestion.service.js';
import type { MonitorView } from '../monitors/monitor-view.js';
import { MonitorsService } from '../monitors/monitors.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { buildCommand, type CommandDto } from './command-builder.js';

export interface SendCommandResult {
  command: Command;
  monitor: MonitorView;
  clearedAlarms: AlarmView[];
}

@Injectable()
export class CommandsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly monitors: MonitorsService,
    private readonly mqtt: MqttIngestionService,
    private readonly realtime: RealtimeService,
  ) {}

  async send(deviceId: string, dto: CommandDto): Promise<SendCommandResult> {
    const monitor = await this.prisma.monitor.findUnique({ where: { deviceId } });
    if (!monitor) {
      throw new NotFoundException('Monitor not found');
    }

    const built = buildCommand(dto);
    if (!built.ok) {
      throw new BadRequestException(built.reason);
    }

    // The simulator expects both flags for set-parameters; fill omitted ones
    // with the current monitor state.
    const command: Command =
      built.command.command === 'set-parameters'
        ? {
            command: 'set-parameters',
            spo2: built.command.spo2 ?? monitor.spo2Enabled,
            temperature: built.command.temperature ?? monitor.temperatureEnabled,
          }
        : built.command;

    // Send to the simulator first: if the broker is unreachable nothing is
    // persisted as if the command had been accepted.
    await this.mqtt.publishCommand(deviceId, command);

    const clearedAlarms = await this.persistCommand(deviceId, command);

    for (const alarm of clearedAlarms) {
      this.realtime.publish('alarm', { action: 'cleared', alarm: toAlarmView(alarm) });
    }
    const view = await this.monitors.getMonitor(deviceId);
    this.realtime.publish('monitor', view);

    return { command, monitor: view, clearedAlarms: clearedAlarms.map(toAlarmView) };
  }

  private async persistCommand(deviceId: string, command: Command): Promise<Alarm[]> {
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.commandLog.create({ data: { deviceId, payload: command } });

      switch (command.command) {
        case 'start':
          await tx.monitor.update({ where: { deviceId }, data: { running: true } });
          break;
        case 'stop':
          await tx.monitor.update({ where: { deviceId }, data: { running: false } });
          break;
        case 'set-parameters':
          await tx.monitor.update({
            where: { deviceId },
            data: {
              spo2Enabled: command.spo2 ?? true,
              temperatureEnabled: command.temperature ?? true,
            },
          });
          break;
        case 'set-scenario':
          await tx.monitor.update({ where: { deviceId }, data: { scenario: command.scenario } });
          break;
        case 'set-threshold':
          await tx.threshold.upsert({
            where: {
              deviceId_parameter_operator: {
                deviceId,
                parameter: command.parameter,
                operator: command.operator,
              },
            },
            create: {
              deviceId,
              parameter: command.parameter,
              operator: command.operator,
              value: command.value,
            },
            update: { value: command.value },
          });
          break;
        case 'remove-threshold': {
          await tx.threshold.deleteMany({
            where: { deviceId, parameter: command.parameter, operator: command.operator },
          });
          // The simulator removes the threshold and silently drops its active
          // alarm, without publishing a `cleared` message: close them locally.
          const activeAlarms = await tx.alarm.findMany({
            where: {
              deviceId,
              type: 'threshold',
              parameter: command.parameter,
              operator: command.operator,
              clearedAt: null,
            },
          });
          const cleared: Alarm[] = [];
          for (const alarm of activeAlarms) {
            const updated = await tx.alarm.update({
              where: { alertId: alarm.alertId },
              data: { clearedAt: now, lastEventAt: now },
            });
            await tx.eventLog.create({
              data: {
                deviceId,
                timestamp: now,
                kind: 'alarm_cleared',
                payload: {
                  alertId: alarm.alertId,
                  reason: 'threshold_removed',
                  parameter: command.parameter,
                  operator: command.operator,
                },
              },
            });
            cleared.push(updated);
          }
          await tx.eventLog.create({
            data: { deviceId, timestamp: now, kind: 'command_sent', payload: command },
          });
          return cleared;
        }
      }

      await tx.eventLog.create({
        data: { deviceId, timestamp: now, kind: 'command_sent', payload: command },
      });
      return [];
    });
  }
}
