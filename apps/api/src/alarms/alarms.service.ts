import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { toAlarmView, type AlarmView } from './alarm-view.js';
import type { AckAlarmDto, ListAlarmsQueryDto } from './alarms.dto.js';

@Injectable()
export class AlarmsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async listAlarms(query: ListAlarmsQueryDto): Promise<AlarmView[]> {
    const state = query.state ?? 'all';
    const alarms = await this.prisma.alarm.findMany({
      where: {
        ...(state === 'active' ? { clearedAt: null } : {}),
        ...(state === 'cleared' ? { clearedAt: { not: null } } : {}),
        ...(query.deviceId ? { deviceId: query.deviceId } : {}),
      },
      orderBy: [{ raisedAt: 'desc' }, { alertId: 'desc' }],
      take: query.limit ?? 100,
    });
    return alarms.map(toAlarmView);
  }

  async acknowledge(alertId: string, dto: AckAlarmDto): Promise<AlarmView> {
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const alarm = await tx.alarm.findUnique({ where: { alertId } });
      if (!alarm) {
        throw new NotFoundException('Alarm not found');
      }
      if (alarm.acknowledgedAt) {
        // Idempotent: acknowledging twice keeps the first acknowledgement.
        return { alarm, changed: false };
      }
      if (alarm.clearedAt) {
        throw new ConflictException('Only active alarms can be acknowledged');
      }
      const updated = await tx.alarm.update({
        where: { alertId },
        data: {
          acknowledgedAt: now,
          acknowledgedBy: dto.acknowledgedBy,
          acknowledgeReason: dto.reason,
          lastEventAt: now,
        },
      });
      await tx.eventLog.create({
        data: {
          deviceId: alarm.deviceId,
          timestamp: now,
          kind: 'alarm_acknowledged',
          payload: {
            alertId,
            acknowledgedBy: dto.acknowledgedBy,
            reason: dto.reason,
          },
        },
      });
      return { alarm: updated, changed: true };
    });

    const view = toAlarmView(result.alarm);
    if (result.changed) {
      this.realtime.publish('alarm', { action: 'acknowledged', alarm: view });
    }
    return view;
  }
}
