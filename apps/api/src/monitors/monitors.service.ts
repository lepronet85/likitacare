import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { toAlarmView } from '../alarms/alarm-view.js';
import type { AlarmView } from '../alarms/alarm-view.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Measurement, Monitor } from '../generated/prisma/client.js';
import type { EventsQueryDto, MeasurementsQueryDto } from './monitors.dto.js';
import type { MonitorLatestView, MonitorView, ThresholdView } from './monitor-view.js';

export interface MeasurementView {
  id: string;
  deviceId: string;
  sequence: number;
  timestamp: string;
  scenario: string | null;
  spo2: number | null;
  temperature: number | null;
  receivedAt: string;
}

export interface MeasurementsPage {
  items: MeasurementView[];
  nextCursor: string | null;
}

export interface EventLogView {
  id: string;
  deviceId: string;
  timestamp: string;
  kind: string;
  payload: unknown;
}

export interface EventsPage {
  items: EventLogView[];
  nextCursor: string | null;
}

function toMeasurementView(row: Measurement): MeasurementView {
  return {
    id: row.id.toString(),
    deviceId: row.deviceId,
    sequence: row.sequence,
    timestamp: row.timestamp.toISOString(),
    scenario: row.scenario,
    spo2: row.spo2,
    temperature: row.temperature,
    receivedAt: row.receivedAt.toISOString(),
  };
}

@Injectable()
export class MonitorsService {
  constructor(private readonly prisma: PrismaService) {}

  async listMonitors(): Promise<MonitorView[]> {
    const monitors = await this.prisma.monitor.findMany({ orderBy: { deviceId: 'asc' } });
    return this.buildViews(monitors);
  }

  async getMonitor(deviceId: string): Promise<MonitorView> {
    const monitor = await this.prisma.monitor.findUnique({ where: { deviceId } });
    if (!monitor) {
      throw new NotFoundException('Monitor not found');
    }
    const [view] = await this.buildViews([monitor]);
    return view;
  }

  async getMeasurements(deviceId: string, query: MeasurementsQueryDto): Promise<MeasurementsPage> {
    await this.assertMonitorExists(deviceId);
    const limit = query.limit ?? 200;
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException('"from" must be before or equal to "to"');
    }

    const rows = await this.prisma.measurement.findMany({
      where: {
        deviceId,
        ...(from || to
          ? { timestamp: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
          : {}),
        ...(query.cursor ? { id: { gt: BigInt(query.cursor) } } : {}),
      },
      orderBy: { id: 'asc' },
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    return {
      items: page.map(toMeasurementView),
      nextCursor: hasMore ? page[page.length - 1].id.toString() : null,
    };
  }

  async getEvents(deviceId: string, query: EventsQueryDto): Promise<EventsPage> {
    await this.assertMonitorExists(deviceId);
    const limit = query.limit ?? 100;
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from.getTime() > to.getTime()) {
      throw new BadRequestException('"from" must be before or equal to "to"');
    }

    const rows = await this.prisma.eventLog.findMany({
      where: {
        deviceId,
        ...(from || to
          ? { timestamp: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
          : {}),
      },
      orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      take: limit,
    });

    return {
      items: rows.map((row) => ({
        id: row.id.toString(),
        deviceId: row.deviceId,
        timestamp: row.timestamp.toISOString(),
        kind: row.kind,
        payload: row.payload,
      })),
      nextCursor: null,
    };
  }

  private async assertMonitorExists(deviceId: string): Promise<void> {
    const monitor = await this.prisma.monitor.findUnique({
      where: { deviceId },
      select: { deviceId: true },
    });
    if (!monitor) {
      throw new NotFoundException('Monitor not found');
    }
  }

  private async buildViews(monitors: Monitor[]): Promise<MonitorView[]> {
    if (monitors.length === 0) {
      return [];
    }
    const deviceIds = monitors.map((monitor) => monitor.deviceId);

    const [latestRows, thresholds, activeAlarms] = await Promise.all([
      Promise.all(
        monitors.map((monitor) =>
          this.prisma.measurement.findFirst({
            where: { deviceId: monitor.deviceId, streamEpoch: monitor.streamEpoch },
            orderBy: { sequence: 'desc' },
          }),
        ),
      ),
      this.prisma.threshold.findMany({
        where: { deviceId: { in: deviceIds } },
        orderBy: [{ parameter: 'asc' }, { operator: 'asc' }],
      }),
      this.prisma.alarm.findMany({
        where: { deviceId: { in: deviceIds }, clearedAt: null },
        orderBy: { raisedAt: 'desc' },
      }),
    ]);

    const latestByDevice = new Map<string, MonitorLatestView | null>();
    monitors.forEach((monitor, index) => {
      const row = latestRows[index];
      latestByDevice.set(
        monitor.deviceId,
        row
          ? {
              sequence: row.sequence,
              timestamp: row.timestamp.toISOString(),
              scenario: row.scenario,
              spo2: row.spo2,
              temperature: row.temperature,
              receivedAt: row.receivedAt.toISOString(),
            }
          : null,
      );
    });

    const thresholdsByDevice = new Map<string, ThresholdView[]>();
    for (const threshold of thresholds) {
      const list = thresholdsByDevice.get(threshold.deviceId) ?? [];
      list.push({ parameter: threshold.parameter, operator: threshold.operator, value: threshold.value });
      thresholdsByDevice.set(threshold.deviceId, list);
    }

    const alarmsByDevice = new Map<string, AlarmView[]>();
    for (const alarm of activeAlarms) {
      const list = alarmsByDevice.get(alarm.deviceId) ?? [];
      list.push(toAlarmView(alarm));
      alarmsByDevice.set(alarm.deviceId, list);
    }

    return monitors.map((monitor) => ({
      deviceId: monitor.deviceId,
      patientId: monitor.patientId,
      scenario: monitor.scenario,
      running: monitor.running,
      spo2Enabled: monitor.spo2Enabled,
      temperatureEnabled: monitor.temperatureEnabled,
      lastSequence: monitor.lastSequence,
      lastReceivedAt: monitor.lastReceivedAt?.toISOString() ?? null,
      lastMeasurementAt: monitor.lastMeasurementAt?.toISOString() ?? null,
      latest: latestByDevice.get(monitor.deviceId) ?? null,
      thresholds: thresholdsByDevice.get(monitor.deviceId) ?? [],
      activeAlarms: alarmsByDevice.get(monitor.deviceId) ?? [],
    }));
  }
}
