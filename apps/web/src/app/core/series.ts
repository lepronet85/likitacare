import type { AlarmView, EventLogView, Parameter, SeriesMetricSummary, SeriesPoint, ThresholdView } from './models';
import type { VitalsPoint } from './monitor-store.service';

export type PeriodKey = '1m' | '15m' | '1h';

export const PERIOD_MS: Record<PeriodKey, number> = {
  '1m': 60_000,
  '15m': 900_000,
  '1h': 3_600_000,
};

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  '1m': '1 min',
  '15m': '15 min',
  '1h': '1 h',
};

export interface ChartPoint {
  timestamp: number;
  value: number | null;
}

export interface TimelineSegment {
  alertId: string;
  type: 'threshold' | 'technical';
  severity: 'critical' | 'warning';
  leftPct: number;
  widthPct: number;
  label: string;
}

export interface TimelineMarker {
  leftPct: number;
  label: string;
}

function parameterValue(point: SeriesPoint | VitalsPoint, parameter: Parameter): number | null {
  return parameter === 'spo2' ? point.spo2 : point.temperature;
}

/**
 * Merges server-side series (bucketed history) with live raw points received
 * after the fetch while "Suivre en direct" is enabled.
 */
export function buildChartPoints(
  seriesPoints: SeriesPoint[],
  livePoints: VitalsPoint[],
  parameter: Parameter,
  windowStart: number,
  windowEnd: number,
  live: boolean,
  fetchedToMs: number,
): ChartPoint[] {
  const result: ChartPoint[] = [];
  const seen = new Set<number>();

  for (const point of seriesPoints) {
    const timestamp = Date.parse(point.timestamp);
    if (timestamp < windowStart || timestamp > windowEnd) {
      continue;
    }
    result.push({ timestamp, value: parameterValue(point, parameter) });
    seen.add(timestamp);
  }

  if (live) {
    for (const point of livePoints) {
      const timestamp = point.timestamp;
      if (timestamp <= fetchedToMs || timestamp < windowStart || timestamp > windowEnd || seen.has(timestamp)) {
        continue;
      }
      result.push({ timestamp, value: parameterValue(point, parameter) });
      seen.add(timestamp);
    }
  }

  return result.sort((first, second) => first.timestamp - second.timestamp);
}

/** Accurate min/max from the server summary, merged with live points after the fetch. */
export function summarizeWithLive(
  base: SeriesMetricSummary,
  liveValues: number[],
): SeriesMetricSummary {
  const baseCount = base.count;
  const liveCount = liveValues.length;
  const count = baseCount + liveCount;
  if (count === 0) {
    return { count: 0, min: null, max: null, avg: null };
  }
  const values = liveValues;
  const liveMin = values.length > 0 ? Math.min(...values) : null;
  const liveMax = values.length > 0 ? Math.max(...values) : null;
  const liveSum = values.reduce((sum, value) => sum + value, 0);
  const baseSum = base.avg !== null && base.count > 0 ? base.avg * base.count : 0;
  const min = base.min === null ? liveMin : liveMin === null ? base.min : Math.min(base.min, liveMin);
  const max = base.max === null ? liveMax : liveMax === null ? base.max : Math.max(base.max, liveMax);
  return {
    count,
    min,
    max,
    avg: (baseSum + liveSum) / count,
  };
}

export function isValueOutOfRange(value: number, thresholds: ThresholdView[]): boolean {
  return thresholds.some((threshold) => {
    if (threshold.operator === 'lt') {
      return value < threshold.value;
    }
    return value > threshold.value;
  });
}

/** Time spent outside the (previewed) thresholds over the displayed points. */
export function computeOutOfRangeMs(points: ChartPoint[], thresholds: ThresholdView[]): number {
  if (points.length < 2 || thresholds.length === 0) {
    return 0;
  }
  let total = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const current = points[index];
    const next = points[index + 1];
    if (current.value !== null && isValueOutOfRange(current.value, thresholds)) {
      total += Math.max(0, next.timestamp - current.timestamp);
    }
  }
  return total;
}

/** Thresholds for one parameter in a "normal zone" description. */
export function normalRange(thresholds: ThresholdView[]): { min: number | null; max: number | null } {
  let min: number | null = null;
  let max: number | null = null;
  for (const threshold of thresholds) {
    if (threshold.operator === 'lt') {
      min = min === null ? threshold.value : Math.max(min, threshold.value);
    } else {
      max = max === null ? threshold.value : Math.min(max, threshold.value);
    }
  }
  return { min, max };
}

export function buildTimelineSegments(
  alarms: AlarmView[],
  windowStart: number,
  windowEnd: number,
): TimelineSegment[] {
  const span = Math.max(1, windowEnd - windowStart);
  const segments: TimelineSegment[] = [];
  for (const alarm of alarms) {
    const raisedAt = Date.parse(alarm.raisedAt);
    const end = alarm.clearedAt ? Date.parse(alarm.clearedAt) : windowEnd;
    if (end < windowStart || raisedAt > windowEnd) {
      continue;
    }
    const startClamped = Math.max(raisedAt, windowStart);
    const endClamped = Math.min(end, windowEnd);
    const leftPct = ((startClamped - windowStart) / span) * 100;
    const widthPct = Math.max(0.6, ((endClamped - startClamped) / span) * 100);
    segments.push({
      alertId: alarm.alertId,
      type: alarm.type,
      severity: alarm.severity,
      leftPct: Math.max(0, Math.min(99.4, leftPct)),
      widthPct: Math.min(100 - leftPct, widthPct),
      label: alarm.message,
    });
  }
  return segments;
}

export function buildTimelineCommandMarkers(
  events: EventLogView[],
  windowStart: number,
  windowEnd: number,
): TimelineMarker[] {
  const span = Math.max(1, windowEnd - windowStart);
  const markers: TimelineMarker[] = [];
  for (const event of events) {
    if (event.kind !== 'command_sent') {
      continue;
    }
    const timestamp = Date.parse(event.timestamp);
    if (timestamp < windowStart || timestamp > windowEnd) {
      continue;
    }
    markers.push({
      leftPct: ((timestamp - windowStart) / span) * 100,
      label: event.kind,
    });
  }
  return markers;
}
