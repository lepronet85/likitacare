import type { AlarmView, SeriesPoint, ThresholdView } from './models';
import {
  buildChartPoints,
  buildTimelineCommandMarkers,
  buildTimelineSegments,
  computeOutOfRangeMs,
  isValueOutOfRange,
  normalRange,
  summarizeWithLive,
} from './series';
import type { VitalsPoint } from './monitor-store.service';

const seriesPoint = (timestamp: string, spo2: number | null, temperature: number | null): SeriesPoint => ({
  timestamp,
  spo2,
  temperature,
  samples: 5,
});

const vitalsPoint = (timestamp: number, spo2: number | null, temperature: number | null): VitalsPoint => ({
  timestamp,
  spo2,
  temperature,
});

const alarm = (overrides: Partial<AlarmView>): AlarmView => ({
  alertId: 'a1',
  deviceId: 'MON-002',
  patientId: 'PAT-0002',
  type: 'threshold',
  severity: 'critical',
  parameter: 'spo2',
  operator: 'lt',
  threshold: 90,
  message: 'SpO2 86 % < 90 %',
  raisedAt: '2026-12-18T12:00:00.000Z',
  raisedValue: 86,
  clearedAt: null,
  clearedValue: null,
  lastEventAt: '2026-12-18T12:00:00.000Z',
  active: true,
  acknowledgedAt: null,
  acknowledgedBy: null,
  acknowledgeReason: null,
  ...overrides,
});

const lt90: ThresholdView = { parameter: 'spo2', operator: 'lt', value: 90 };

describe('series helpers', () => {
  it('merges fetched buckets with live points only after the fetch window', () => {
    const base = [
      seriesPoint('2026-12-18T12:00:10.000Z', 97, 36.8),
      seriesPoint('2026-12-18T12:00:20.000Z', 96, 36.9),
    ];
    const live = [
      vitalsPoint(Date.parse('2026-12-18T12:00:20.000Z'), 96, 36.9),
      vitalsPoint(Date.parse('2026-12-18T12:00:22.000Z'), 94, 37),
      vitalsPoint(Date.parse('2026-12-18T12:00:24.000Z'), null, 37.1),
    ];
    const windowStart = Date.parse('2026-12-18T12:00:00.000Z');
    const windowEnd = Date.parse('2026-12-18T12:01:00.000Z');
    const fetchedTo = Date.parse('2026-12-18T12:00:20.000Z');

    const livePoints = buildChartPoints(base, live, 'spo2', windowStart, windowEnd, true, fetchedTo);
    expect(livePoints.map((point) => [point.timestamp, point.value])).toEqual([
      [Date.parse('2026-12-18T12:00:10.000Z'), 97],
      [Date.parse('2026-12-18T12:00:20.000Z'), 96],
      [Date.parse('2026-12-18T12:00:22.000Z'), 94],
      [Date.parse('2026-12-18T12:00:24.000Z'), null],
    ]);

    const frozen = buildChartPoints(base, live, 'spo2', windowStart, windowEnd, false, fetchedTo);
    expect(frozen).toHaveLength(2);
  });

  it('merges live values into the accurate server summary', () => {
    const base = { count: 2, min: 90, max: 100, avg: 95 };
    const merged = summarizeWithLive(base, [82, 84]);
    expect(merged.count).toBe(4);
    expect(merged.min).toBe(82);
    expect(merged.max).toBe(100);
    expect(merged.avg).toBeCloseTo((95 * 2 + 82 + 84) / 4, 5);
    expect(summarizeWithLive({ count: 0, min: null, max: null, avg: null }, [])).toEqual({
      count: 0,
      min: null,
      max: null,
      avg: null,
    });
  });

  it('detects values outside thresholds and accumulates out-of-range time', () => {
    expect(isValueOutOfRange(85, [lt90])).toBe(true);
    expect(isValueOutOfRange(95, [lt90])).toBe(false);
    const points = [
      { timestamp: 0, value: 95 },
      { timestamp: 1000, value: 95 },
      { timestamp: 2000, value: 85 },
      { timestamp: 4000, value: 86 },
      { timestamp: 5000, value: 92 },
    ];
    expect(computeOutOfRangeMs(points, [lt90])).toBe(3000);
    expect(computeOutOfRangeMs(points, [])).toBe(0);
  });

  it('computes the normal range from lower and upper thresholds', () => {
    const thresholds: ThresholdView[] = [
      { parameter: 'temperature', operator: 'lt', value: 35 },
      { parameter: 'temperature', operator: 'gt', value: 38.5 },
    ];
    expect(normalRange(thresholds)).toEqual({ min: 35, max: 38.5 });
    expect(normalRange([lt90])).toEqual({ min: 90, max: null });
    expect(normalRange([])).toEqual({ min: null, max: null });
  });

  it('builds timeline segments clamped to the last hour', () => {
    const windowStart = Date.parse('2026-12-18T11:00:00.000Z');
    const windowEnd = Date.parse('2026-12-18T12:00:00.000Z');
    const segments = buildTimelineSegments(
      [
        alarm({
          raisedAt: '2026-12-18T11:30:00.000Z',
          clearedAt: '2026-12-18T11:40:00.000Z',
          active: false,
        }),
        alarm({
          alertId: 'a2',
          type: 'technical',
          severity: 'warning',
          raisedAt: '2026-12-18T10:00:00.000Z',
          clearedAt: '2026-12-18T10:10:00.000Z',
          active: false,
        }),
        alarm({ alertId: 'a3', raisedAt: '2026-12-18T11:50:00.000Z', clearedAt: null }),
      ],
      windowStart,
      windowEnd,
    );
    expect(segments).toHaveLength(2);
    expect(segments[0].leftPct).toBeCloseTo(50, 1);
    expect(segments[0].widthPct).toBeCloseTo(16.666, 1);
    expect(segments[1].leftPct).toBeCloseTo(83.333, 1);
    expect(segments[1].widthPct).toBeCloseTo(16.666, 1);
  });

  it('builds timeline command markers only for command events inside the window', () => {
    const markers = buildTimelineCommandMarkers(
      [
        {
          id: '1',
          deviceId: 'MON-002',
          timestamp: '2026-12-18T11:30:00.000Z',
          kind: 'command_sent',
          payload: { command: 'stop' },
        },
        {
          id: '2',
          deviceId: 'MON-002',
          timestamp: '2026-12-18T11:40:00.000Z',
          kind: 'alarm_raised',
          payload: {},
        },
        {
          id: '3',
          deviceId: 'MON-002',
          timestamp: '2026-12-18T10:00:00.000Z',
          kind: 'command_sent',
          payload: { command: 'start' },
        },
      ],
      Date.parse('2026-12-18T11:00:00.000Z'),
      Date.parse('2026-12-18T12:00:00.000Z'),
    );
    expect(markers).toHaveLength(1);
    expect(markers[0].leftPct).toBeCloseTo(50, 1);
  });
});
