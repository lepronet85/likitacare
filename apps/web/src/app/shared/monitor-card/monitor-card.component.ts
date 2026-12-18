import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  alarmDisplayMessage,
  bedLabel,
  formatAge,
  formatDuration,
  formatSpO2,
  formatTemperature,
} from '../../core/format';
import type { MonitorView } from '../../core/models';
import { monitorStatus, primaryAlarm } from '../../core/monitor-status';
import type { VitalsPoint } from '../../core/monitor-store.service';
import { SparklineComponent } from '../sparkline/sparkline.component';
import { StatusBadgeComponent } from '../status-badge/status-badge.component';

@Component({
  selector: 'app-monitor-card',
  imports: [RouterLink, SparklineComponent, StatusBadgeComponent],
  templateUrl: './monitor-card.component.html',
  styleUrl: './monitor-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonitorCardComponent {
  readonly monitor = input.required<MonitorView>();
  readonly history = input<VitalsPoint[]>([]);
  readonly now = input<number>(Date.now());

  protected readonly status = computed(() => monitorStatus(this.monitor(), this.now()));
  protected readonly alarm = computed(() => primaryAlarm(this.monitor()));
  protected readonly bed = computed(() => bedLabel(this.monitor().deviceId));

  protected readonly alarmBannerVisible = computed(() => {
    const code = this.status().code;
    return (code === 'alarm' || code === 'technical') && this.alarm() !== null;
  });

  protected readonly alarmBannerText = computed(() => {
    const alarm = this.alarm();
    if (!alarm) {
      return '';
    }
    const since = formatDuration(this.now() - Date.parse(alarm.raisedAt));
    const acknowledged = alarm.acknowledgedAt ? ' · acquittée' : '';
    return `${alarmDisplayMessage(alarm)} · depuis ${since}${acknowledged}`;
  });

  protected readonly staleNotice = computed(() => {
    const code = this.status().code;
    if (code !== 'stale' && code !== 'no-data') {
      return null;
    }
    const latest = this.monitor().latest;
    if (!latest) {
      return 'Aucune donnée reçue pour ce moniteur';
    }
    return `Aucune donnée depuis ${formatAge(this.now() - Date.parse(latest.receivedAt))}`;
  });

  protected readonly footerText = computed(() => {
    const monitor = this.monitor();
    const latest = monitor.latest;
    if (!latest) {
      return monitor.running ? 'Aucune donnée reçue' : 'Envoi arrêté · aucune mesure reçue';
    }
    const age = formatAge(this.now() - Date.parse(latest.receivedAt));
    const sequence = latest.sequence.toLocaleString('fr-FR');
    if (!monitor.running) {
      return `Envoi arrêté · dernière mesure il y a ${age}`;
    }
    return `Dernière donnée il y a ${age} · séquence ${sequence}`;
  });

  protected readonly spo2Disabled = computed(() => !this.monitor().spo2Enabled);
  protected readonly temperatureDisabled = computed(() => !this.monitor().temperatureEnabled);
  protected readonly spo2Alarmed = computed(() => this.hasThresholdAlarm('spo2'));
  protected readonly temperatureAlarmed = computed(() => this.hasThresholdAlarm('temperature'));
  protected readonly spo2Empty = computed(() => this.monitor().latest?.spo2 === null || this.monitor().latest === null);

  protected readonly spo2Value = computed(() => formatSpO2(this.monitor().latest?.spo2 ?? null));
  protected readonly temperatureValue = computed(() => formatTemperature(this.monitor().latest?.temperature ?? null));
  protected readonly temperatureEmpty = computed(
    () => this.monitor().latest?.temperature === null || this.monitor().latest === null,
  );

  protected readonly spo2Points = computed(() =>
    this.history()
      .map((point) => point.spo2)
      .filter((value): value is number => value !== null),
  );
  protected readonly temperaturePoints = computed(() =>
    this.history()
      .map((point) => point.temperature)
      .filter((value): value is number => value !== null),
  );

  private hasThresholdAlarm(parameter: 'spo2' | 'temperature'): boolean {
    return this.monitor().activeAlarms.some(
      (alarm) => alarm.active && alarm.type === 'threshold' && alarm.parameter === parameter,
    );
  }
}
