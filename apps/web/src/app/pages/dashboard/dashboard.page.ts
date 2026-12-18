import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  alarmDisplayMessage,
  bedLabel,
  formatAge,
  formatDuration,
  formatParameterValue,
  operatorSymbol,
  parameterUnit,
} from '../../core/format';
import type { AlarmView, MonitorView } from '../../core/models';
import { MonitorStore } from '../../core/monitor-store.service';
import { monitorStatus, STALE_DATA_MS, type MonitorStatusCode } from '../../core/monitor-status';
import { MonitorCardComponent } from '../../shared/monitor-card/monitor-card.component';

type StatusFilter = 'all' | 'alarm' | 'stable' | 'stopped';
type SortOption = 'severity' | 'bed' | 'patient';

const STATUS_ORDER: Record<MonitorStatusCode, number> = {
  alarm: 0,
  technical: 1,
  stale: 2,
  'no-data': 3,
  stable: 4,
  stopped: 5,
};

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, MonitorCardComponent],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPage {
  protected readonly store = inject(MonitorStore);

  protected readonly filter = signal<StatusFilter>('all');
  protected readonly search = signal('');
  protected readonly sort = signal<SortOption>('severity');

  protected readonly filterOptions: ReadonlyArray<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: 'Tous' },
    { key: 'alarm', label: 'En alarme' },
    { key: 'stable', label: 'Stables' },
    { key: 'stopped', label: 'Arrêtés' },
  ];
  protected readonly sortOptions: ReadonlyArray<{ key: SortOption; label: string }> = [
    { key: 'severity', label: 'Gravité' },
    { key: 'bed', label: 'Lit' },
    { key: 'patient', label: 'Patient' },
  ];

  private readonly statusByDevice = computed(() => {
    const now = this.store.clock();
    const map = new Map<string, ReturnType<typeof monitorStatus>>();
    for (const monitor of this.store.monitors()) {
      map.set(monitor.deviceId, monitorStatus(monitor, now));
    }
    return map;
  });

  protected readonly counts = computed<Record<StatusFilter, number>>(() => {
    const counts: Record<StatusFilter, number> = { all: 0, alarm: 0, stable: 0, stopped: 0 };
    for (const status of this.statusByDevice().values()) {
      counts.all += 1;
      if (status.code === 'alarm' || status.code === 'technical') {
        counts.alarm += 1;
      } else if (status.code === 'stable') {
        counts.stable += 1;
      } else if (status.code === 'stopped') {
        counts.stopped += 1;
      }
    }
    return counts;
  });

  protected readonly filteredMonitors = computed<MonitorView[]>(() => {
    const filter = this.filter();
    const search = this.search().trim().toLowerCase();
    const sort = this.sort();
    const statuses = this.statusByDevice();

    const result = this.store.monitors().filter((monitor) => {
      const status = statuses.get(monitor.deviceId);
      if (!status) {
        return false;
      }
      if (filter === 'alarm' && status.code !== 'alarm' && status.code !== 'technical') {
        return false;
      }
      if (filter === 'stable' && status.code !== 'stable') {
        return false;
      }
      if (filter === 'stopped' && status.code !== 'stopped') {
        return false;
      }
      if (search.length > 0) {
        const haystack = `${monitor.deviceId} ${monitor.patientId} ${bedLabel(monitor.deviceId)}`.toLowerCase();
        return haystack.includes(search);
      }
      return true;
    });

    return result.sort((first, second) => {
      if (sort === 'bed') {
        return first.deviceId.localeCompare(second.deviceId);
      }
      if (sort === 'patient') {
        return first.patientId.localeCompare(second.patientId) || first.deviceId.localeCompare(second.deviceId);
      }
      const firstStatus = statuses.get(first.deviceId)?.code ?? 'stable';
      const secondStatus = statuses.get(second.deviceId)?.code ?? 'stable';
      const order = STATUS_ORDER[firstStatus] - STATUS_ORDER[secondStatus];
      return order !== 0 ? order : first.deviceId.localeCompare(second.deviceId);
    });
  });

  protected readonly summary = computed(() => {
    const now = this.store.clock();
    const activeAlarms = this.store.activeAlarms();
    const criticalAlarms = activeAlarms.filter((alarm) => alarm.type === 'threshold' || alarm.severity === 'critical');
    const technicalAlarms = activeAlarms.filter((alarm) => alarm.type === 'technical');

    const latestAt = this.store.latestReceivedAt();
    const latestAgeMs = latestAt === null ? null : Math.max(0, now - latestAt);
    const latestFresh = latestAgeMs !== null && latestAgeMs <= STALE_DATA_MS;

    let criticalSubtitle = 'aucune alarme critique';
    if (criticalAlarms.length === 1) {
      const alarm = criticalAlarms[0];
      criticalSubtitle = alarm.parameter === 'spo2' ? 'SpO2 basse' : 'Température hors seuil';
    } else if (criticalAlarms.length > 1) {
      criticalSubtitle = `${criticalAlarms.length} alarmes critiques`;
    }

    const technicalSubtitle =
      technicalAlarms.length === 0
        ? 'aucune alerte technique'
        : technicalAlarms.length === 1
          ? 'capteur débranché'
          : `${technicalAlarms.length} alertes techniques`;

    return {
      runningValue: `${this.store.runningMonitors()} / ${this.store.totalMonitors()}`,
      stoppedSubtitle: `${this.store.stoppedMonitors()} arrêté${this.store.stoppedMonitors() > 1 ? 's' : ''}`,
      criticalCount: criticalAlarms.length,
      criticalSubtitle,
      technicalCount: technicalAlarms.length,
      technicalSubtitle,
      latestAge: latestAgeMs === null ? '—' : formatAge(latestAgeMs),
      latestSubtitle:
        latestAgeMs === null ? 'aucune donnée reçue' : latestFresh ? 'aucune perte détectée' : 'données interrompues',
      latestTone: latestAgeMs === null ? 'muted' : latestFresh ? 'ok' : 'technical',
    };
  });

  protected readonly showConnectionBanner = computed(() => {
    const connection = this.store.connection();
    return (connection === 'reconnecting' || connection === 'disconnected') && this.store.lastSyncedAt() !== null;
  });

  protected readonly connectionBannerText = computed(() => {
    const connection = this.store.connection();
    if (connection === 'disconnected') {
      return 'Connexion au serveur perdue. Les données affichées peuvent ne plus être à jour.';
    }
    return 'Connexion au serveur interrompue, tentative de reconnexion en cours…';
  });

  constructor() {
    this.store.start();
  }

  protected onSearchInput(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected onSortChange(event: Event): void {
    this.sort.set((event.target as HTMLSelectElement).value as SortOption);
  }

  protected resetFilters(): void {
    this.filter.set('all');
    this.search.set('');
    this.sort.set('severity');
  }

  protected alarmTitle(alarm: AlarmView): string {
    const bed = bedLabel(alarm.deviceId);
    if (alarm.type === 'technical') {
      return `${bed} · ${alarm.parameter === 'spo2' ? 'Capteur SpO2' : 'Capteur température'}`;
    }
    return `${bed} · ${alarmDisplayMessage(alarm)}`;
  }

  protected alarmSubtitle(alarm: AlarmView): string {
    const acknowledged = alarm.acknowledgedAt ? 'acquittée' : 'non acquittée';
    if (alarm.type === 'technical') {
      return `Alerte technique · ${acknowledged}`;
    }
    const thresholdValue =
      alarm.threshold === null ? '?' : formatParameterValue(alarm.threshold, alarm.parameter);
    const threshold = `${operatorSymbol(alarm.operator)} ${thresholdValue} ${parameterUnit(alarm.parameter)}`;
    const severity = alarm.severity === 'critical' ? 'critique' : 'avertissement';
    return `Seuil ${threshold} · ${severity} · ${acknowledged}`;
  }

  protected elapsed(alarm: AlarmView): string {
    return formatDuration(this.store.clock() - Date.parse(alarm.raisedAt));
  }
}
