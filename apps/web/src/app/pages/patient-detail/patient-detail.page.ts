import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription, concatMap, finalize, from, interval } from 'rxjs';
import { ApiService } from '../../core/api.service';
import {
  alarmBannerSubtitle,
  alarmBannerTitle,
  bedLabel,
  commandSummary,
  formatAge,
  formatDuration,
  formatParameterValue,
  formatSpO2,
  formatStatDuration,
  formatTemperature,
  formatThreshold,
  formatTime,
  parameterUnit,
} from '../../core/format';
import type {
  AlarmView,
  EventLogView,
  Parameter,
  SendCommandRequest,
  SeriesResponse,
  ThresholdView,
} from '../../core/models';
import { GENERIC_ERROR_MESSAGE, MonitorStore } from '../../core/monitor-store.service';
import { monitorStatus, primaryAlarm } from '../../core/monitor-status';
import {
  buildChartPoints,
  buildTimelineCommandMarkers,
  buildTimelineSegments,
  computeOutOfRangeMs,
  isValueOutOfRange,
  PERIOD_LABEL,
  PERIOD_MS,
  summarizeWithLive,
  type PeriodKey,
} from '../../core/series';
import { AckAlarmModalComponent } from '../../shared/ack-alarm-modal/ack-alarm-modal.component';
import { StatusBadgeComponent } from '../../shared/status-badge/status-badge.component';
import { VitalChartComponent } from '../../shared/vital-chart/vital-chart.component';

type ThresholdField = 'spo2Lt' | 'temperatureLt' | 'temperatureGt';

interface ThresholdDraft {
  spo2Lt: number;
  temperatureLt: number;
  temperatureGt: number;
}

const DEFAULT_THRESHOLDS: ThresholdDraft = {
  spo2Lt: 90,
  temperatureLt: 35,
  temperatureGt: 38.5,
};

const THRESHOLD_BOUNDS: Record<ThresholdField, { min: number; max: number; step: number; integer: boolean }> = {
  spo2Lt: { min: 60, max: 100, step: 1, integer: true },
  temperatureLt: { min: 25, max: 40, step: 0.1, integer: false },
  temperatureGt: { min: 30, max: 45, step: 0.1, integer: false },
};

const EMPTY_SUMMARY = { count: 0, min: null, max: null, avg: null };

const SCENARIO_LABELS: Record<string, string> = {
  normal: 'Normal',
  desaturation: 'Désaturation',
  fever: 'Fièvre',
  hypothermia: 'Hypothermie',
  'sensor-disconnected': 'Capteur débranché',
};

@Component({
  selector: 'app-patient-detail-page',
  imports: [RouterLink, VitalChartComponent, AckAlarmModalComponent, StatusBadgeComponent],
  templateUrl: './patient-detail.page.html',
  styleUrl: './patient-detail.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PatientDetailPage {
  readonly deviceId = input.required<string>();

  protected readonly store = inject(MonitorStore);
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly periods: ReadonlyArray<{ key: PeriodKey; label: string }> = [
    { key: '1m', label: PERIOD_LABEL['1m'] },
    { key: '15m', label: PERIOD_LABEL['15m'] },
    { key: '1h', label: PERIOD_LABEL['1h'] },
  ];

  // --- Period / display controls ---
  protected readonly period = signal<PeriodKey>('15m');
  protected readonly periodLabel = computed(() => PERIOD_LABEL[this.period()]);
  protected readonly live = signal(true);
  protected readonly showMarkers = signal(true);
  protected readonly showNormalZone = signal(true);
  protected readonly frozenEnd = signal<number | null>(null);

  protected readonly windowEnd = computed(() => (this.live() ? this.store.clock() : this.frozenEnd() ?? this.store.clock()));
  protected readonly windowStart = computed(() => this.windowEnd() - PERIOD_MS[this.period()]);

  // --- Monitor / store state ---
  protected readonly monitor = computed(() => this.store.monitors().find((item) => item.deviceId === this.deviceId()) ?? null);
  protected readonly bed = computed(() => bedLabel(this.deviceId()));
  protected readonly loading = computed(() => this.store.loading() && this.monitor() === null);
  protected readonly notFound = computed(
    () => !this.store.loading() && this.monitor() === null && this.store.error() === null && this.store.lastSyncedAt() !== null,
  );
  protected readonly status = computed(() => {
    const monitor = this.monitor();
    return monitor ? monitorStatus(monitor, this.store.clock()) : null;
  });
  protected readonly primaryAlarm = computed(() => {
    const monitor = this.monitor();
    return monitor ? primaryAlarm(monitor) : null;
  });
  protected readonly otherActiveAlarmsCount = computed(() => {
    const monitor = this.monitor();
    if (!monitor) {
      return 0;
    }
    const active = monitor.activeAlarms.filter((alarm) => alarm.active);
    return Math.max(0, active.length - (this.primaryAlarm() ? 1 : 0));
  });
  protected readonly deviceAlarms = computed(() =>
    this.store.alarms().filter((alarm) => alarm.deviceId === this.deviceId()),
  );

  // --- Series ---
  protected readonly series = signal<SeriesResponse | null>(null);
  protected readonly seriesLoading = signal(false);
  protected readonly seriesError = signal<string | null>(null);
  private seriesSubscription: Subscription | null = null;

  // --- Events ---
  protected readonly events = signal<EventLogView[]>([]);
  protected readonly eventsLoading = signal(false);
  protected readonly eventsError = signal<string | null>(null);
  private eventsSubscription: Subscription | null = null;

  // --- Thresholds (draft = preview before applying) ---
  protected readonly draft = signal<ThresholdDraft>({ ...DEFAULT_THRESHOLDS });
  protected readonly applyingThresholds = signal(false);
  protected readonly thresholdsError = signal<string | null>(null);
  private lastSyncedThresholdsSignature = '';

  protected readonly appliedValues = computed<ThresholdDraft>(() => {
    const thresholds = this.monitor()?.thresholds ?? [];
    const find = (parameter: Parameter, operator: 'lt' | 'gt', fallback: number): number =>
      thresholds.find((threshold) => threshold.parameter === parameter && threshold.operator === operator)?.value ??
      fallback;
    return {
      spo2Lt: find('spo2', 'lt', DEFAULT_THRESHOLDS.spo2Lt),
      temperatureLt: find('temperature', 'lt', DEFAULT_THRESHOLDS.temperatureLt),
      temperatureGt: find('temperature', 'gt', DEFAULT_THRESHOLDS.temperatureGt),
    };
  });
  protected readonly appliedThresholdsSignature = computed(() =>
    this.monitor() ? JSON.stringify(this.appliedValues()) : 'null',
  );
  protected readonly previewThresholds = computed<ThresholdView[]>(() => {
    const draft = this.draft();
    return [
      { parameter: 'spo2', operator: 'lt', value: draft.spo2Lt },
      { parameter: 'temperature', operator: 'lt', value: draft.temperatureLt },
      { parameter: 'temperature', operator: 'gt', value: draft.temperatureGt },
    ];
  });
  protected readonly spo2Thresholds = computed(() =>
    this.previewThresholds().filter((threshold) => threshold.parameter === 'spo2'),
  );
  protected readonly temperatureThresholds = computed(() =>
    this.previewThresholds().filter((threshold) => threshold.parameter === 'temperature'),
  );
  protected readonly draftDirty = computed(() => {
    const draft = this.draft();
    const applied = this.appliedValues();
    return (
      Math.abs(draft.spo2Lt - applied.spo2Lt) > 0.001 ||
      Math.abs(draft.temperatureLt - applied.temperatureLt) > 0.001 ||
      Math.abs(draft.temperatureGt - applied.temperatureGt) > 0.001
    );
  });

  // --- Commands (start/stop) ---
  protected readonly togglePending = signal(false);
  protected readonly commandError = signal<string | null>(null);

  // --- Acknowledgement modal ---
  protected readonly ackAlarm = signal<AlarmView | null>(null);
  protected readonly ackPending = signal(false);
  protected readonly ackError = signal<string | null>(null);

  // --- Chart data ---
  protected readonly currentSpo2 = computed(() => this.monitor()?.latest?.spo2 ?? null);
  protected readonly currentTemperature = computed(() => this.monitor()?.latest?.temperature ?? null);
  protected readonly spo2Value = computed(() => formatSpO2(this.currentSpo2()));
  protected readonly temperatureValue = computed(() => formatTemperature(this.currentTemperature()));

  private readonly fetchedToMs = computed(() => {
    const series = this.series();
    return series ? Date.parse(series.to) : 0;
  });

  protected readonly spo2Points = computed(() =>
    buildChartPoints(
      this.series()?.points ?? [],
      this.store.historyFor(this.deviceId()),
      'spo2',
      this.windowStart(),
      this.windowEnd(),
      this.live(),
      this.fetchedToMs(),
    ),
  );
  protected readonly temperaturePoints = computed(() =>
    buildChartPoints(
      this.series()?.points ?? [],
      this.store.historyFor(this.deviceId()),
      'temperature',
      this.windowStart(),
      this.windowEnd(),
      this.live(),
      this.fetchedToMs(),
    ),
  );

  private readonly liveValuesAfterFetch = computed(() => {
    if (!this.live()) {
      return { spo2: [] as number[], temperature: [] as number[] };
    }
    const fetchedTo = this.fetchedToMs();
    const start = this.windowStart();
    const end = this.windowEnd();
    const points = this.store
      .historyFor(this.deviceId())
      .filter((point) => point.timestamp > fetchedTo && point.timestamp >= start && point.timestamp <= end);
    return {
      spo2: points.map((point) => point.spo2).filter((value): value is number => value !== null),
      temperature: points.map((point) => point.temperature).filter((value): value is number => value !== null),
    };
  });

  protected readonly spo2Stats = computed(() => {
    const base = this.series()?.summary.spo2 ?? EMPTY_SUMMARY;
    const summary = summarizeWithLive(base, this.liveValuesAfterFetch().spo2);
    return { ...summary, outOfRangeMs: computeOutOfRangeMs(this.spo2Points(), this.spo2Thresholds()) };
  });
  protected readonly temperatureStats = computed(() => {
    const base = this.series()?.summary.temperature ?? EMPTY_SUMMARY;
    const summary = summarizeWithLive(base, this.liveValuesAfterFetch().temperature);
    return { ...summary, outOfRangeMs: computeOutOfRangeMs(this.temperaturePoints(), this.temperatureThresholds()) };
  });

  protected readonly spo2Out = computed(() => {
    const monitor = this.monitor();
    const value = this.currentSpo2();
    return monitor?.spo2Enabled !== false && value !== null && isValueOutOfRange(value, this.spo2Thresholds());
  });
  protected readonly temperatureOut = computed(() => {
    const monitor = this.monitor();
    const value = this.currentTemperature();
    return monitor?.temperatureEnabled !== false && value !== null && isValueOutOfRange(value, this.temperatureThresholds());
  });
  protected readonly spo2Pill = computed<{ tone: string; label: string }>(() => {
    if (this.monitor()?.spo2Enabled === false) {
      return { tone: 'neutral', label: 'Désactivé' };
    }
    const value = this.currentSpo2();
    if (value === null) {
      return { tone: 'neutral', label: 'Aucune donnée' };
    }
    if (!this.spo2Out()) {
      return { tone: 'ok', label: 'Dans les seuils' };
    }
    const below = this.spo2Thresholds().some((threshold) => threshold.operator === 'lt' && value < threshold.value);
    return { tone: 'alarm', label: below ? 'Sous le seuil' : 'Au-dessus du seuil' };
  });
  protected readonly temperaturePill = computed<{ tone: string; label: string }>(() => {
    if (this.monitor()?.temperatureEnabled === false) {
      return { tone: 'neutral', label: 'Désactivé' };
    }
    if (this.currentTemperature() === null) {
      return { tone: 'neutral', label: 'Aucune donnée' };
    }
    return this.temperatureOut()
      ? { tone: 'alarm', label: 'Hors seuils' }
      : { tone: 'ok', label: 'Dans les seuils' };
  });

  // --- Timeline (last hour) ---
  protected readonly timelineEnd = computed(() => (this.live() ? this.store.clock() : this.frozenEnd() ?? this.store.clock()));
  protected readonly timelineStart = computed(() => this.timelineEnd() - 3_600_000);
  protected readonly timelineSegments = computed(() =>
    buildTimelineSegments(this.deviceAlarms(), this.timelineStart(), this.timelineEnd()),
  );
  protected readonly timelineMarkers = computed(() =>
    buildTimelineCommandMarkers(this.events(), this.timelineStart(), this.timelineEnd()),
  );
  protected readonly timelineTicks = computed(() => {
    const start = this.timelineStart();
    const end = this.timelineEnd();
    const span = end - start;
    const ticks: Array<{ leftPct: number; label: string; anchor: 'start' | 'middle' | 'end' }> = [];
    for (let index = 0; index <= 4; index += 1) {
      const fraction = index / 4;
      ticks.push({
        leftPct: fraction * 100,
        label: index === 4 && this.live() ? 'maintenant' : formatTime(start + span * fraction, false),
        anchor: index === 0 ? 'start' : index === 4 ? 'end' : 'middle',
      });
    }
    return ticks;
  });

  protected readonly visibleEvents = computed(() => {
    const start = this.windowStart();
    const end = this.windowEnd();
    return this.events()
      .filter((event) => {
        const timestamp = Date.parse(event.timestamp);
        return timestamp >= start && timestamp <= end;
      })
      .slice(0, 80);
  });

  private currentDevice: string | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.seriesSubscription?.unsubscribe();
      this.eventsSubscription?.unsubscribe();
    });

    // Reload the chart series when the monitor or period changes.
    effect(() => {
      const deviceId = this.deviceId();
      const period = this.period();
      if (deviceId !== this.currentDevice) {
        this.currentDevice = deviceId;
        untracked(() => {
          this.series.set(null);
          this.events.set([]);
          this.lastSyncedThresholdsSignature = '';
          this.frozenEnd.set(null);
          this.live.set(true);
        });
      }
      untracked(() => this.loadSeriesForWindow(deviceId, period));
    });

    // Keep the draft thresholds in sync with applied thresholds coming from the API/SSE.
    effect(() => {
      const signature = this.appliedThresholdsSignature();
      if (signature === 'null' || this.applyingThresholds()) {
        return;
      }
      if (signature === this.lastSyncedThresholdsSignature) {
        return;
      }
      this.lastSyncedThresholdsSignature = signature;
      const applied = this.appliedValues();
      untracked(() => this.draft.set({ ...applied }));
    });

    // Reload the event journal when alarms or monitor configuration change.
    effect(() => {
      const deviceId = this.deviceId();
      const monitor = this.monitor();
      const alarmSignature = this.store
        .alarms()
        .filter((alarm) => alarm.deviceId === deviceId)
        .map((alarm) => `${alarm.alertId}:${alarm.clearedAt ?? ''}:${alarm.acknowledgedAt ?? ''}`)
        .join('|');
      const monitorSignature = monitor ? `${monitor.running}:${JSON.stringify(monitor.thresholds)}` : '';
      void alarmSignature;
      void monitorSignature;
      untracked(() => this.loadEvents(deviceId));
    });

    // Periodic refresh keeps the sliding window complete while following live data.
    interval(30_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.live() && !this.seriesLoading()) {
          this.loadSeriesForWindow(this.deviceId(), this.period());
          this.loadEvents(this.deviceId());
        }
      });
  }

  protected scenarioLabel(scenario: string | null | undefined): string {
    return scenario ? SCENARIO_LABELS[scenario] ?? scenario : '—';
  }

  protected formatAgeSince(iso: string | null | undefined): string {
    if (!iso) {
      return '—';
    }
    return `il y a ${formatAge(this.store.clock() - Date.parse(iso))}`;
  }

  protected sequenceLabel(sequence: number | null | undefined): string {
    return sequence === null || sequence === undefined ? '—' : sequence.toLocaleString('fr-FR');
  }

  protected alarmTitle(alarm: AlarmView): string {
    return alarmBannerTitle(alarm);
  }

  protected alarmSubtitle(alarm: AlarmView): string {
    const base = alarmBannerSubtitle(alarm, this.store.clock());
    const others = this.otherActiveAlarmsCount();
    return others > 0 ? `${base} · +${others} autre${others > 1 ? 's' : ''} alarme${others > 1 ? 's' : ''} active${others > 1 ? 's' : ''}` : base;
  }

  protected metricLabel(value: number | null, parameter: Parameter): string {
    if (value === null) {
      return '—';
    }
    return `${formatParameterValue(value, parameter)} ${parameterUnit(parameter)}`;
  }

  protected statLabel(parameter: Parameter): string {
    if (parameter === 'spo2') {
      return this.spo2Thresholds().some((threshold) => threshold.operator === 'lt')
        ? 'Temps sous le seuil'
        : 'Temps hors seuils';
    }
    return 'Temps hors seuils';
  }

  protected formatOutOfRange(ms: number): string {
    return formatStatDuration(ms);
  }

  protected setPeriod(period: PeriodKey): void {
    if (this.period() !== period) {
      this.period.set(period);
    }
  }

  protected onLiveChange(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.live.set(checked);
    const now = Date.now();
    this.frozenEnd.set(checked ? null : now);
    this.loadSeriesForWindow(this.deviceId(), this.period());
  }

  protected onMarkersChange(event: Event): void {
    this.showMarkers.set((event.target as HTMLInputElement).checked);
  }

  protected onNormalZoneChange(event: Event): void {
    this.showNormalZone.set((event.target as HTMLInputElement).checked);
  }

  protected retrySeries(): void {
    this.loadSeriesForWindow(this.deviceId(), this.period());
  }

  protected retryEvents(): void {
    this.loadEvents(this.deviceId());
  }

  protected appliedSpo2Label(): string {
    return formatThreshold('spo2', this.appliedValues().spo2Lt);
  }

  protected appliedTemperatureLtLabel(): string {
    return formatThreshold('temperature', this.appliedValues().temperatureLt);
  }

  protected appliedTemperatureGtLabel(): string {
    return formatThreshold('temperature', this.appliedValues().temperatureGt);
  }

  protected thresholdBounds(field: ThresholdField): { min: number; max: number; step: number } {
    return THRESHOLD_BOUNDS[field];
  }

  protected onThresholdInput(field: ThresholdField, event: Event): void {
    const input = event.target as HTMLInputElement;
    const parsed = Number.parseFloat(input.value);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const bounds = THRESHOLD_BOUNDS[field];
    if (parsed < bounds.min || parsed > bounds.max) {
      return;
    }
    const value = bounds.integer ? Math.round(parsed) : Math.round(parsed * 10) / 10;
    this.draft.update((current) => ({ ...current, [field]: value }));
  }

  protected onThresholdBlur(field: ThresholdField, event: Event): void {
    const input = event.target as HTMLInputElement;
    const parsed = Number.parseFloat(input.value);
    const bounds = THRESHOLD_BOUNDS[field];
    if (!Number.isFinite(parsed)) {
      input.value = String(this.draft()[field]);
      return;
    }
    const clamped = Math.min(bounds.max, Math.max(bounds.min, parsed));
    const value = bounds.integer ? Math.round(clamped) : Math.round(clamped * 10) / 10;
    this.draft.update((current) => ({ ...current, [field]: value }));
    input.value = String(value);
  }

  protected cancelThresholds(): void {
    if (this.applyingThresholds()) {
      return;
    }
    this.thresholdsError.set(null);
    this.draft.set({ ...this.appliedValues() });
  }

  protected applyThresholds(): void {
    if (!this.draftDirty() || this.applyingThresholds()) {
      return;
    }
    const deviceId = this.deviceId();
    const draft = this.draft();
    const applied = this.appliedValues();
    const requests: SendCommandRequest[] = [];
    if (Math.abs(draft.spo2Lt - applied.spo2Lt) > 0.001) {
      requests.push({ command: 'set-threshold', parameter: 'spo2', operator: 'lt', value: draft.spo2Lt });
    }
    if (Math.abs(draft.temperatureLt - applied.temperatureLt) > 0.001) {
      requests.push({ command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: draft.temperatureLt });
    }
    if (Math.abs(draft.temperatureGt - applied.temperatureGt) > 0.001) {
      requests.push({ command: 'set-threshold', parameter: 'temperature', operator: 'gt', value: draft.temperatureGt });
    }
    if (requests.length === 0) {
      return;
    }
    this.applyingThresholds.set(true);
    this.thresholdsError.set(null);
    from(requests)
      .pipe(
        concatMap((request) => this.api.sendCommand(deviceId, request)),
        finalize(() => this.applyingThresholds.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        error: () => {
          this.thresholdsError.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }

  protected togglePublishing(): void {
    const monitor = this.monitor();
    if (!monitor || this.togglePending()) {
      return;
    }
    this.togglePending.set(true);
    this.commandError.set(null);
    this.api
      .sendCommand(monitor.deviceId, { command: monitor.running ? 'stop' : 'start' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.togglePending.set(false),
        error: () => {
          this.togglePending.set(false);
          this.commandError.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }

  protected openAck(): void {
    const alarm = this.primaryAlarm();
    if (!alarm || alarm.acknowledgedAt) {
      return;
    }
    this.ackError.set(null);
    this.ackAlarm.set(alarm);
  }

  protected closeAck(): void {
    if (this.ackPending()) {
      return;
    }
    this.ackAlarm.set(null);
    this.ackError.set(null);
  }

  protected confirmAck(payload: { acknowledgedBy: string; reason: string }): void {
    const alarm = this.ackAlarm();
    if (!alarm || this.ackPending()) {
      return;
    }
    this.ackPending.set(true);
    this.ackError.set(null);
    this.api
      .acknowledgeAlarm(alarm.alertId, payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.ackPending.set(false);
          this.ackAlarm.set(null);
        },
        error: () => {
          this.ackPending.set(false);
          this.ackError.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }

  protected eventTime(event: EventLogView): string {
    return formatTime(Date.parse(event.timestamp));
  }

  protected eventInfo(event: EventLogView): { title: string; subtitle: string; tone: string } {
    const payload =
      typeof event.payload === 'object' && event.payload !== null
        ? (event.payload as Record<string, unknown>)
        : {};
    switch (event.kind) {
      case 'alarm_raised': {
        const message = typeof payload['message'] === 'string' ? payload['message'] : '';
        const technical = payload['type'] === 'technical';
        return {
          title: `Alarme ${technical ? 'technique' : 'seuil'} levée${message ? ` · ${message}` : ''}`,
          subtitle:
            payload['source'] === 'simulator_sync'
              ? 'État synchronisé depuis le moniteur'
              : `Sévérité ${payload['severity'] === 'warning' ? 'avertissement' : 'critique'}`,
          tone: technical ? 'technical' : 'alarm',
        };
      }
      case 'alarm_cleared': {
        const reason = payload['reason'];
        const reasonLabel =
          reason === 'threshold_removed'
            ? 'Seuil supprimé'
            : reason === 'simulator_sync'
              ? 'Synchronisation moniteur'
              : reason === 'superseded_by_monitor_alert'
                ? 'Nouvelle alarme du moniteur'
                : reason === 'duplicate_active_alarm'
                  ? 'Doublon nettoyé'
                  : 'Retour dans les seuils';
        return {
          title: 'Alarme terminée',
          subtitle: reasonLabel,
          tone: 'ok',
        };
      }
      case 'alarm_acknowledged': {
        const by = typeof payload['acknowledgedBy'] === 'string' ? payload['acknowledgedBy'] : 'soignant';
        const reason = typeof payload['reason'] === 'string' ? payload['reason'] : '';
        return {
          title: `Alarme acquittée par ${by}`,
          subtitle: reason.length > 0 ? `Motif : ${reason}` : 'Acquittement enregistré',
          tone: 'info',
        };
      }
      case 'command_sent':
        return {
          title: `Commande envoyée · ${commandSummary(payload)}`,
          subtitle: 'Transmise au moniteur',
          tone: 'info',
        };
      case 'sequence_gap': {
        const missing = payload['missing'];
        return {
          title: `Données manquantes · ${String(missing ?? '?')} message(s)`,
          subtitle: `Séquences ${String(payload['previousSequence'] ?? '?')} → ${String(payload['receivedSequence'] ?? '?')}`,
          tone: 'warning',
        };
      }
      case 'sequence_reset':
        return {
          title: 'Redémarrage du moniteur détecté',
          subtitle: `Séquence réinitialisée (${String(payload['previousLastSequence'] ?? '?')} → ${String(payload['receivedSequence'] ?? '?')})`,
          tone: 'warning',
        };
      default:
        return { title: event.kind, subtitle: '', tone: 'info' };
    }
  }

  protected elapsed(raisedAt: string): string {
    return formatDuration(this.store.clock() - Date.parse(raisedAt));
  }

  private loadSeriesForWindow(deviceId: string, period: PeriodKey): void {
    const endMs = this.live() ? Date.now() : this.frozenEnd() ?? Date.now();
    const startMs = endMs - PERIOD_MS[period];
    this.seriesLoading.set(true);
    this.seriesError.set(null);
    this.seriesSubscription?.unsubscribe();
    this.seriesSubscription = this.api
      .getSeries(deviceId, {
        from: new Date(startMs).toISOString(),
        to: new Date(endMs).toISOString(),
        points: 600,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (series) => {
          this.series.set(series);
          this.seriesLoading.set(false);
        },
        error: () => {
          this.seriesError.set(GENERIC_ERROR_MESSAGE);
          this.seriesLoading.set(false);
        },
      });
  }

  private loadEvents(deviceId: string): void {
    const to = new Date();
    const from = new Date(to.getTime() - 3_600_000);
    this.eventsLoading.set(true);
    this.eventsError.set(null);
    this.eventsSubscription?.unsubscribe();
    this.eventsSubscription = this.api
      .getEvents(deviceId, { from: from.toISOString(), to: to.toISOString(), limit: 300 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.events.set(page.items);
          this.eventsLoading.set(false);
        },
        error: () => {
          this.eventsError.set(GENERIC_ERROR_MESSAGE);
          this.eventsLoading.set(false);
        },
      });
  }
}
