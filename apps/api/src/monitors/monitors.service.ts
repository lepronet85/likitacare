import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { toAlarmView } from '../alarms/alarm-view.js';
import type { AlarmView } from '../alarms/alarm-view.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Measurement, Monitor } from '../generated/prisma/client.js';
import type { EventsQueryDto, MeasurementsQueryDto, SeriesQueryDto } from './monitors.dto.js';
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

export interface SeriesPointView {
  timestamp: string;
  spo2: number | null;
  temperature: number | null;
  samples: number;
}

export interface SeriesMetricSummary {
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
}

export interface SeriesResponse {
  from: string;
  to: string;
  bucketSeconds: number;
  points: SeriesPointView[];
  summary: {
    spo2: SeriesMetricSummary;
    temperature: SeriesMetricSummary;
  };
}

interface SeriesRow {
  timestamp: Date;
  spo2: number | null;
  temperature: number | null;
  samples: number;
}

interface SeriesSummaryRow {
  spo2_count: number;
  spo2_min: number | null;
  spo2_max: number | null;
  spo2_avg: number | null;
  temperature_count: number;
  temperature_min: number | null;
  temperature_max: number | null;
  temperature_avg: number | null;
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

  async getSeries(deviceId: string, query: SeriesQueryDto): Promise<SeriesResponse> {
    await this.assertMonitorExists(deviceId);
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 15 * 60 * 1_000);
    if (from.getTime() >= to.getTime()) {
      throw new BadRequestException('"from" must be before "to"');
    }
    const targetPoints = query.points ?? 600;
    const durationSeconds = (to.getTime() - from.getTime()) / 1_000;
    const bucketSeconds = Math.max(0.2, durationSeconds / targetPoints);

    const rows = await this.prisma.$queryRaw<SeriesRow[]>`
      SELECT
        date_bin(make_interval(secs => ${bucketSeconds}::double precision), "timestamp", ${from}::timestamptz)
          + make_interval(secs => ${bucketSeconds}::double precision / 2) AS "timestamp",
        AVG(spo2)::float8 AS spo2,
        AVG(temperature)::float8 AS temperature,
        COUNT(*)::int AS samples
      FROM measurements
      WHERE device_id = ${deviceId}
        AND "timestamp" >= ${from}::timestamptz
        AND "timestamp" <= ${to}::timestamptz
      GROUP BY 1
      ORDER BY 1 ASC
    `;

    const summaryRows = await this.prisma.$queryRaw<SeriesSummaryRow[]>`
      SELECT
        COUNT(spo2)::int AS spo2_count,
        MIN(spo2)::float8 AS spo2_min,
        MAX(spo2)::float8 AS spo2_max,
        AVG(spo2)::float8 AS spo2_avg,
        COUNT(temperature)::int AS temperature_count,
        MIN(temperature)::float8 AS temperature_min,
        MAX(temperature)::float8 AS temperature_max,
        AVG(temperature)::float8 AS temperature_avg
      FROM measurements
      WHERE device_id = ${deviceId}
        AND "timestamp" >= ${from}::timestamptz
        AND "timestamp" <= ${to}::timestamptz
    `;
    const summary = summaryRows[0];

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      bucketSeconds: Number(bucketSeconds.toFixed(3)),
      points: rows.map((row) => ({
        timestamp: new Date(row.timestamp).toISOString(),
        spo2: row.spo2,
        temperature: row.temperature,
        samples: row.samples,
      })),
      summary: {
        spo2: {
          count: summary?.spo2_count ?? 0,
          min: summary?.spo2_min ?? null,
          max: summary?.spo2_max ?? null,
          avg: summary?.spo2_avg ?? null,
        },
        temperature: {
          count: summary?.temperature_count ?? 0,
          min: summary?.temperature_min ?? null,
          max: summary?.temperature_max ?? null,
          avg: summary?.temperature_avg ?? null,
        },
      },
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
