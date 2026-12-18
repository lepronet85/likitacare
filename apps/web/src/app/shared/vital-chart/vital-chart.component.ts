import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import {
  alarmDisplayMessage,
  formatParameterValue,
  formatTime,
  operatorSymbol,
} from '../../core/format';
import type { AlarmView, Parameter, ThresholdView } from '../../core/models';
import { normalRange, type ChartPoint } from '../../core/series';

const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 212;
const PLOT_LEFT = 48;
const PLOT_RIGHT = 988;
const PLOT_TOP = 14;
const PLOT_BOTTOM = 176;

interface MappedPoint {
  timestamp: number;
  value: number | null;
  x: number;
  y: number | null;
}

interface HoverInfo {
  x: number;
  y: number;
  leftPct: number;
  time: string;
  valueLabel: string;
  alarmLabel: string | null;
}

@Component({
  selector: 'app-vital-chart',
  templateUrl: './vital-chart.component.html',
  styleUrl: './vital-chart.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VitalChartComponent {
  readonly title = input.required<string>();
  readonly unit = input.required<string>();
  readonly parameter = input.required<Parameter>();
  readonly points = input.required<ChartPoint[]>();
  readonly thresholds = input<ThresholdView[]>([]);
  readonly alarms = input<AlarmView[]>([]);
  readonly markersVisible = input(true);
  readonly normalZoneVisible = input(true);
  readonly color = input('var(--color-chart-spo2)');
  readonly windowStart = input.required<number>();
  readonly windowEnd = input.required<number>();
  readonly liveEnd = input(true);
  readonly ariaLabel = input('Courbe sur la période sélectionnée');

  protected readonly viewWidth = VIEW_WIDTH;
  protected readonly viewHeight = VIEW_HEIGHT;
  protected readonly plotLeft = PLOT_LEFT;
  protected readonly plotRight = PLOT_RIGHT;
  protected readonly plotTop = PLOT_TOP;
  protected readonly plotBottom = PLOT_BOTTOM;

  private readonly hoverIndex = signal<number | null>(null);

  protected readonly parameterThresholds = computed(() =>
    this.thresholds().filter((threshold) => threshold.parameter === this.parameter()),
  );

  protected readonly parameterAlarms = computed(() =>
    this.alarms().filter((alarm) => alarm.parameter === this.parameter()),
  );

  protected readonly domain = computed(() => {
    const values: number[] = [];
    for (const point of this.points()) {
      if (point.value !== null && Number.isFinite(point.value)) {
        values.push(point.value);
      }
    }
    for (const threshold of this.parameterThresholds()) {
      values.push(threshold.value);
    }
    if (this.parameter() === 'spo2') {
      const rawMin = values.length > 0 ? Math.min(...values) : 80;
      const min = Math.max(60, Math.floor((rawMin - 2) / 5) * 5);
      return { min, max: 100 };
    }
    if (values.length === 0) {
      return { min: 34, max: 40 };
    }
    const min = Math.floor(Math.min(...values) - 0.5);
    const max = Math.max(Math.ceil(Math.max(...values) + 0.5), min + 2);
    return { min, max };
  });

  protected readonly mappedPoints = computed<MappedPoint[]>(() => {
    const start = this.windowStart();
    const end = this.windowEnd();
    const plotWidth = PLOT_RIGHT - PLOT_LEFT;
    const span = Math.max(1, end - start);
    return this.points().map((point) => {
      const ratio = (point.timestamp - start) / span;
      return {
        timestamp: point.timestamp,
        value: point.value,
        x: PLOT_LEFT + Math.min(1, Math.max(0, ratio)) * plotWidth,
        y: point.value === null ? null : this.yFor(point.value),
      };
    });
  });

  protected readonly lineSegments = computed<string[]>(() => {
    const segments: string[] = [];
    let current: string[] = [];
    for (const point of this.mappedPoints()) {
      if (point.value === null || point.y === null) {
        if (current.length > 1) {
          segments.push(current.join(' '));
        }
        current = [];
        continue;
      }
      current.push(`${current.length === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`);
    }
    if (current.length > 1) {
      segments.push(current.join(' '));
    }
    return segments;
  });

  protected readonly yTicks = computed(() => {
    const { min, max } = this.domain();
    const step =
      this.parameter() === 'spo2' ? (max - min <= 30 ? 5 : 10) : max - min <= 8 ? 1 : 2;
    const ticks: Array<{ value: number; y: number; label: string }> = [];
    for (let value = min; value <= max + 1e-9; value += step) {
      const rounded = Math.round(value * 10) / 10;
      ticks.push({
        value: rounded,
        y: this.yFor(rounded),
        label: Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ','),
      });
    }
    return ticks;
  });

  protected readonly xTicks = computed(() => {
    const start = this.windowStart();
    const end = this.windowEnd();
    const span = Math.max(1, end - start);
    const withSeconds = span <= 5 * 60_000;
    const ticks: Array<{ x: number; label: string; anchor: 'start' | 'middle' | 'end' }> = [];
    const steps = 5;
    for (let index = 0; index <= steps; index += 1) {
      const fraction = index / steps;
      const timestamp = start + span * fraction;
      const isLast = index === steps;
      ticks.push({
        x: PLOT_LEFT + (PLOT_RIGHT - PLOT_LEFT) * fraction,
        label: isLast && this.liveEnd() ? 'maintenant' : formatTime(timestamp, withSeconds),
        anchor: index === 0 ? 'start' : isLast ? 'end' : 'middle',
      });
    }
    return ticks;
  });

  protected readonly hasThresholds = computed(() => this.parameterThresholds().length > 0);

  protected readonly normalBand = computed<{ top: number; bottom: number } | null>(() => {
    if (!this.normalZoneVisible() || !this.hasThresholds()) {
      return null;
    }
    const range = normalRange(this.parameterThresholds());
    const top = range.max === null ? PLOT_TOP : this.yFor(range.max);
    const bottom = range.min === null ? PLOT_BOTTOM : this.yFor(range.min);
    const clampedTop = Math.min(PLOT_BOTTOM, Math.max(PLOT_TOP, top));
    const clampedBottom = Math.min(PLOT_BOTTOM, Math.max(PLOT_TOP, bottom));
    if (clampedBottom - clampedTop < 1) {
      return null;
    }
    return { top: clampedTop, bottom: clampedBottom };
  });

  protected readonly thresholdLines = computed(() => {
    return this.parameterThresholds()
      .map((threshold) => {
        const y = this.yFor(threshold.value);
        if (y < PLOT_TOP - 1 || y > PLOT_BOTTOM + 1) {
          return null;
        }
        const labelValue = formatParameterValue(threshold.value, this.parameter());
        return {
          y,
          label: `${operatorSymbol(threshold.operator)} ${labelValue} ${this.unit()}`,
        };
      })
      .filter((line): line is { y: number; label: string } => line !== null);
  });

  protected readonly alarmMarkers = computed(() => {
    if (!this.markersVisible()) {
      return [];
    }
    const start = this.windowStart();
    const end = this.windowEnd();
    const maxX = PLOT_RIGHT;
    const minX = PLOT_LEFT;
    const markers: Array<{
      alertId: string;
      xStart: number;
      xEnd: number;
      width: number;
      active: boolean;
      tone: 'critical' | 'technical';
      title: string;
    }> = [];
    for (const alarm of this.parameterAlarms()) {
      const raisedAt = Date.parse(alarm.raisedAt);
      const clearedAt = alarm.clearedAt ? Date.parse(alarm.clearedAt) : end;
      if (raisedAt > end || clearedAt < start) {
        continue;
      }
      const xStart = Math.min(maxX, Math.max(minX, this.xFor(raisedAt, start, end)));
      const xEnd = Math.min(maxX, Math.max(minX, this.xFor(clearedAt, start, end)));
      markers.push({
        alertId: alarm.alertId,
        xStart,
        xEnd,
        width: Math.max(1, xEnd - xStart),
        active: alarm.clearedAt === null,
        tone: alarm.type === 'technical' ? 'technical' : 'critical',
        title: `${formatTime(raisedAt)} · ${alarmDisplayMessage(alarm)}`,
      });
    }
    return markers;
  });

  protected readonly hoverInfo = computed<HoverInfo | null>(() => {
    const index = this.hoverIndex();
    if (index === null) {
      return null;
    }
    const point = this.mappedPoints()[index];
    if (!point || point.value === null || point.y === null) {
      return null;
    }
    const timestamp = point.timestamp;
    let alarmLabel: string | null = null;
    for (const alarm of this.parameterAlarms()) {
      const raisedAt = Date.parse(alarm.raisedAt);
      const clearedAt = alarm.clearedAt ? Date.parse(alarm.clearedAt) : Number.POSITIVE_INFINITY;
      if (timestamp >= raisedAt && timestamp <= clearedAt) {
        const acknowledged = alarm.acknowledgedAt ? 'acquittée' : 'non acquittée';
        alarmLabel = `Alarme ${alarm.type === 'technical' ? 'technique' : 'critique'} · ${acknowledged}`;
        break;
      }
    }
    const valueLabel = `${this.title()} ${formatParameterValue(point.value, this.parameter())} ${this.unit()}`;
    return {
      x: point.x,
      y: point.y,
      leftPct: Math.min(86, Math.max(14, (point.x / VIEW_WIDTH) * 100)),
      time: formatTime(timestamp),
      valueLabel,
      alarmLabel,
    };
  });

  protected onPointerMove(event: PointerEvent): void {
    const target = event.currentTarget as SVGSVGElement | null;
    if (!target) {
      return;
    }
    const mapped = this.mappedPoints();
    if (mapped.length === 0) {
      return;
    }
    const rect = target.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    const xView = ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH;
    const start = this.windowStart();
    const end = this.windowEnd();
    const ratio = (xView - PLOT_LEFT) / (PLOT_RIGHT - PLOT_LEFT);
    const timestamp = start + Math.min(1, Math.max(0, ratio)) * (end - start);

    let nearestIndex: number | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    mapped.forEach((point, index) => {
      if (point.value === null) {
        return;
      }
      const distance = Math.abs(point.timestamp - timestamp);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestIndex = index;
      }
    });
    this.hoverIndex.set(nearestIndex);
  }

  protected onPointerLeave(): void {
    this.hoverIndex.set(null);
  }

  private xFor(timestamp: number, start: number, end: number): number {
    const span = Math.max(1, end - start);
    return PLOT_LEFT + ((timestamp - start) / span) * (PLOT_RIGHT - PLOT_LEFT);
  }

  private yFor(value: number): number {
    const { min, max } = this.domain();
    const ratio = Math.min(1, Math.max(0, (value - min) / Math.max(0.0001, max - min)));
    return PLOT_BOTTOM - ratio * (PLOT_BOTTOM - PLOT_TOP);
  }
}
