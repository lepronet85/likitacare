import { ChangeDetectionStrategy, Component, computed, inject, signal, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { concatMap, from } from 'rxjs';
import { buildAlarmsCsv } from '../../core/alarms-csv';
import { ApiService } from '../../core/api.service';
import {
  alarmElapsed,
  bedLabel,
  formatParameterValue,
  formatThreshold,
  formatTime,
  operatorSymbol,
  parameterLabel,
  parameterUnit,
} from '../../core/format';
import type { AlarmView, MonitorView, Operator, Parameter, SendCommandRequest } from '../../core/models';
import { GENERIC_ERROR_MESSAGE, MonitorStore } from '../../core/monitor-store.service';
import { AckAlarmModalComponent } from '../../shared/ack-alarm-modal/ack-alarm-modal.component';

type AlarmFilter = 'all' | 'active' | 'critical' | 'technical';
type PeriodFilter = 'today' | '7d' | 'all';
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

@Component({
  selector: 'app-alarms-page',
  imports: [RouterLink, AckAlarmModalComponent],
  templateUrl: './alarms.page.html',
  styleUrl: './alarms.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AlarmsPage {
  protected readonly store = inject(MonitorStore);
  protected readonly bedLabel = bedLabel;
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filterOptions: ReadonlyArray<{ key: AlarmFilter; label: string }> = [
    { key: 'all', label: 'Toutes' },
    { key: 'active', label: 'Actives' },
    { key: 'critical', label: 'Critiques' },
    { key: 'technical', label: 'Techniques' },
  ];
  protected readonly periodOptions: ReadonlyArray<{ key: PeriodFilter; label: string }> = [
    { key: 'today', label: "Aujourd'hui" },
    { key: '7d', label: '7 derniers jours' },
    { key: 'all', label: 'Tout' },
  ];

  protected readonly filter = signal<AlarmFilter>('all');
  protected readonly monitorFilter = signal<string>('all');
  protected readonly periodFilter = signal<PeriodFilter>('today');

  protected readonly monitors = computed(() => this.store.monitors());
  protected readonly monitorOptions = computed(() =>
    this.monitors().map((monitor) => ({
      deviceId: monitor.deviceId,
      label: `${bedLabel(monitor.deviceId)} · ${monitor.deviceId}`,
    })),
  );

  protected readonly scopedAlarms = computed<AlarmView[]>(() => {
    const monitor = this.monitorFilter();
    const period = this.periodFilter();
    const now = new Date(this.store.clock());
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const since = period === 'today' ? startOfToday : period === '7d' ? now.getTime() - 7 * 86_400_000 : null;
    return this.store
      .alarms()
      .filter((alarm) => {
        if (monitor !== 'all' && alarm.deviceId !== monitor) {
          return false;
        }
        if (since === null) {
          return true;
        }
        // Active alarms always stay visible, even if raised before the period start.
        return alarm.active || Date.parse(alarm.raisedAt) >= since;
      })
      .sort((first, second) => Date.parse(second.raisedAt) - Date.parse(first.raisedAt));
  });

  protected readonly counts = computed<Record<AlarmFilter, number>>(() => {
    const counts: Record<AlarmFilter, number> = { all: 0, active: 0, critical: 0, technical: 0 };
    for (const alarm of this.scopedAlarms()) {
      counts.all += 1;
      if (alarm.active) {
        counts.active += 1;
      }
      if (alarm.type === 'threshold' || alarm.severity === 'critical') {
        counts.critical += 1;
      }
      if (alarm.type === 'technical') {
        counts.technical += 1;
      }
    }
    return counts;
  });

  protected readonly filteredAlarms = computed<AlarmView[]>(() => {
    const filter = this.filter();
    return this.scopedAlarms().filter((alarm) => {
      if (filter === 'active') {
        return alarm.active;
      }
      if (filter === 'critical') {
        return alarm.type === 'threshold' || alarm.severity === 'critical';
      }
      if (filter === 'technical') {
        return alarm.type === 'technical';
      }
      return true;
    });
  });

  protected readonly ackAlarm = signal<AlarmView | null>(null);
  protected readonly ackPending = signal(false);
  protected readonly ackError = signal<string | null>(null);

  protected readonly editingDeviceId = signal<string | null>(null);
  protected readonly editDraft = signal<ThresholdDraft>({ ...DEFAULT_THRESHOLDS });
  protected readonly pendingDeviceId = signal<string | null>(null);
  protected readonly thresholdsError = signal<string | null>(null);

  protected readonly applyAllOpen = signal(false);
  protected readonly applyAllDraft = signal<ThresholdDraft>({ ...DEFAULT_THRESHOLDS });
  protected readonly applyAllPending = signal(false);
  protected readonly applyAllError = signal<string | null>(null);

  constructor() {
    this.store.start();
  }

  protected onFilterChange(event: Event): void {
    this.monitorFilter.set((event.target as HTMLSelectElement).value);
  }

  protected onPeriodChange(event: Event): void {
    this.periodFilter.set((event.target as HTMLSelectElement).value as PeriodFilter);
  }

  protected alarmStateLabel(alarm: AlarmView): string {
    if (!alarm.active) {
      return 'Terminé';
    }
    return alarm.type === 'technical' ? 'Actif · technique' : 'Actif · critique';
  }

  protected alarmStateTone(alarm: AlarmView): string {
    if (!alarm.active) {
      return 'ended';
    }
    return alarm.type === 'technical' ? 'technical' : 'critical';
  }

  protected alarmTypeLabel(alarm: AlarmView): string {
    if (alarm.type === 'technical') {
      return alarm.parameter === 'spo2' ? 'Capteur SpO2' : 'Capteur température';
    }
    return parameterLabel(alarm.parameter);
  }

  protected alarmValueLabel(alarm: AlarmView): string {
    if (alarm.type === 'technical' || alarm.raisedValue === null) {
      return '—';
    }
    return `${formatParameterValue(alarm.raisedValue, alarm.parameter)} ${parameterUnit(alarm.parameter)}`;
  }

  protected alarmThresholdLabel(alarm: AlarmView): string {
    if (alarm.type === 'technical') {
      return 'débranché';
    }
    if (alarm.threshold === null) {
      return '—';
    }
    return `${operatorSymbol(alarm.operator)} ${formatParameterValue(alarm.threshold, alarm.parameter)} ${parameterUnit(alarm.parameter)}`;
  }

  protected alarmDuration(alarm: AlarmView): string {
    return alarmElapsed(alarm, this.store.clock());
  }

  protected alarmStartTime(alarm: AlarmView): string {
    return formatTime(Date.parse(alarm.raisedAt));
  }

  protected acknowledgedLabel(alarm: AlarmView): string {
    if (!alarm.acknowledgedAt || !alarm.acknowledgedBy) {
      return '—';
    }
    return `${alarm.acknowledgedBy} · ${formatTime(Date.parse(alarm.acknowledgedAt), false)}`;
  }

  protected exportCsv(): void {
    const csv = buildAlarmsCsv(this.filteredAlarms(), this.store.clock());
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `alarmes-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  protected openAck(alarm: AlarmView): void {
    if (alarm.acknowledgedAt) {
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

  protected thresholdValue(monitor: MonitorView, parameter: Parameter, operator: Operator): number {
    const found = monitor.thresholds.find(
      (threshold) => threshold.parameter === parameter && threshold.operator === operator,
    )?.value;
    if (found !== undefined) {
      return found;
    }
    if (parameter === 'spo2') {
      return DEFAULT_THRESHOLDS.spo2Lt;
    }
    return operator === 'gt' ? DEFAULT_THRESHOLDS.temperatureGt : DEFAULT_THRESHOLDS.temperatureLt;
  }

  protected thresholdLabel(monitor: MonitorView, parameter: Parameter, operator: Operator): string {
    return formatThreshold(parameter, this.thresholdValue(monitor, parameter, operator));
  }

  protected thresholdBounds(field: ThresholdField): { min: number; max: number; step: number } {
    return THRESHOLD_BOUNDS[field];
  }

  protected startEdit(monitor: MonitorView): void {
    if (this.pendingDeviceId() !== null) {
      return;
    }
    this.thresholdsError.set(null);
    this.editDraft.set({
      spo2Lt: this.thresholdValue(monitor, 'spo2', 'lt'),
      temperatureLt: this.thresholdValue(monitor, 'temperature', 'lt'),
      temperatureGt: this.thresholdValue(monitor, 'temperature', 'gt'),
    });
    this.editingDeviceId.set(monitor.deviceId);
  }

  protected cancelEdit(): void {
    if (this.pendingDeviceId() !== null) {
      return;
    }
    this.editingDeviceId.set(null);
    this.thresholdsError.set(null);
  }

  protected onEditInput(field: ThresholdField, event: Event): void {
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
    this.editDraft.update((current) => ({ ...current, [field]: value }));
  }

  protected onEditBlur(field: ThresholdField, event: Event): void {
    const input = event.target as HTMLInputElement;
    const parsed = Number.parseFloat(input.value);
    const bounds = THRESHOLD_BOUNDS[field];
    if (!Number.isFinite(parsed)) {
      input.value = String(this.editDraft()[field]);
      return;
    }
    const clamped = Math.min(bounds.max, Math.max(bounds.min, parsed));
    const value = bounds.integer ? Math.round(clamped) : Math.round(clamped * 10) / 10;
    this.editDraft.update((current) => ({ ...current, [field]: value }));
    input.value = String(value);
  }

  protected saveEdit(monitor: MonitorView): void {
    if (this.pendingDeviceId() !== null) {
      return;
    }
    const draft = this.editDraft();
    const requests: SendCommandRequest[] = [];
    if (Math.abs(draft.spo2Lt - this.thresholdValue(monitor, 'spo2', 'lt')) > 0.001) {
      requests.push({ command: 'set-threshold', parameter: 'spo2', operator: 'lt', value: draft.spo2Lt });
    }
    if (Math.abs(draft.temperatureLt - this.thresholdValue(monitor, 'temperature', 'lt')) > 0.001) {
      requests.push({ command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: draft.temperatureLt });
    }
    if (Math.abs(draft.temperatureGt - this.thresholdValue(monitor, 'temperature', 'gt')) > 0.001) {
      requests.push({ command: 'set-threshold', parameter: 'temperature', operator: 'gt', value: draft.temperatureGt });
    }
    if (requests.length === 0) {
      this.editingDeviceId.set(null);
      return;
    }
    this.pendingDeviceId.set(monitor.deviceId);
    this.thresholdsError.set(null);
    from(requests)
      .pipe(
        concatMap((request) => this.api.sendCommand(monitor.deviceId, request)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        complete: () => {
          this.pendingDeviceId.set(null);
          this.editingDeviceId.set(null);
        },
        error: () => {
          this.pendingDeviceId.set(null);
          this.thresholdsError.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }

  protected startMonitor(deviceId: string): void {
    if (this.pendingDeviceId() !== null) {
      return;
    }
    this.pendingDeviceId.set(deviceId);
    this.thresholdsError.set(null);
    this.api
      .sendCommand(deviceId, { command: 'start' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        complete: () => this.pendingDeviceId.set(null),
        error: () => {
          this.pendingDeviceId.set(null);
          this.thresholdsError.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }

  protected monitorStateTone(monitor: MonitorView): string {
    if (this.pendingDeviceId() === monitor.deviceId) {
      return 'pending';
    }
    return monitor.running ? 'active' : 'stopped';
  }

  protected monitorStateLabel(monitor: MonitorView): string {
    if (this.pendingDeviceId() === monitor.deviceId) {
      return 'En attente…';
    }
    return monitor.running ? 'Actif' : 'Arrêté';
  }

  protected openApplyAll(): void {
    this.applyAllError.set(null);
    this.applyAllDraft.set({ ...DEFAULT_THRESHOLDS });
    this.applyAllOpen.set(true);
  }

  protected closeApplyAll(): void {
    if (this.applyAllPending()) {
      return;
    }
    this.applyAllOpen.set(false);
    this.applyAllError.set(null);
  }

  protected onApplyAllBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.closeApplyAll();
    }
  }

  protected onEscape(): void {
    if (this.applyAllOpen()) {
      this.closeApplyAll();
    }
  }

  protected onApplyAllInput(field: ThresholdField, event: Event): void {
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
    this.applyAllDraft.update((current) => ({ ...current, [field]: value }));
  }

  protected onApplyAllBlur(field: ThresholdField, event: Event): void {
    const input = event.target as HTMLInputElement;
    const parsed = Number.parseFloat(input.value);
    const bounds = THRESHOLD_BOUNDS[field];
    if (!Number.isFinite(parsed)) {
      input.value = String(this.applyAllDraft()[field]);
      return;
    }
    const clamped = Math.min(bounds.max, Math.max(bounds.min, parsed));
    const value = bounds.integer ? Math.round(clamped) : Math.round(clamped * 10) / 10;
    this.applyAllDraft.update((current) => ({ ...current, [field]: value }));
    input.value = String(value);
  }

  protected submitApplyAll(): void {
    if (this.applyAllPending()) {
      return;
    }
    const monitors = this.monitors();
    if (monitors.length === 0) {
      this.applyAllOpen.set(false);
      return;
    }
    const draft = this.applyAllDraft();
    const requests: Array<{ deviceId: string; command: SendCommandRequest }> = [];
    for (const monitor of monitors) {
      requests.push({
        deviceId: monitor.deviceId,
        command: { command: 'set-threshold', parameter: 'spo2', operator: 'lt', value: draft.spo2Lt },
      });
      requests.push({
        deviceId: monitor.deviceId,
        command: { command: 'set-threshold', parameter: 'temperature', operator: 'lt', value: draft.temperatureLt },
      });
      requests.push({
        deviceId: monitor.deviceId,
        command: { command: 'set-threshold', parameter: 'temperature', operator: 'gt', value: draft.temperatureGt },
      });
    }
    this.applyAllPending.set(true);
    this.applyAllError.set(null);
    from(requests)
      .pipe(
        concatMap(({ deviceId, command }) => this.api.sendCommand(deviceId, command)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        complete: () => {
          this.applyAllPending.set(false);
          this.applyAllOpen.set(false);
        },
        error: () => {
          this.applyAllPending.set(false);
          this.applyAllError.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }
}
