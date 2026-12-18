import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, catchError, finalize, forkJoin, interval, map, of, switchMap } from 'rxjs';
import { ApiService } from './api.service';
import { compareAlarmPriority, isSameLocalDay } from './format';
import type {
  AlarmRealtimeData,
  AlarmView,
  MeasurementView,
  MonitorView,
  RealtimeEnvelope,
  VitalsEvent,
} from './models';
import { RealtimeService } from './realtime.service';

export interface VitalsPoint {
  timestamp: number;
  spo2: number | null;
  temperature: number | null;
}

export const HISTORY_WINDOW_MS = 60_000;
const HISTORY_LIMIT = 400;
export const GENERIC_ERROR_MESSAGE = 'Un incident est survenu, réessayez plus tard ou contactez le support.';

@Injectable({ providedIn: 'root' })
export class MonitorStore {
  private readonly api = inject(ApiService);
  private readonly realtime = inject(RealtimeService);
  private readonly destroyRef = inject(DestroyRef);

  private started = false;
  private refreshing = false;
  private clockSubscription: Subscription | null = null;

  readonly monitors = signal<MonitorView[]>([]);
  readonly alarms = signal<AlarmView[]>([]);
  readonly historyByDevice = signal<Record<string, VitalsPoint[]>>({});
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly lastSyncedAt = signal<number | null>(null);
  readonly clock = signal(Date.now());
  readonly connection = this.realtime.status;

  readonly activeAlarms = computed(() =>
    this.alarms()
      .filter((alarm) => alarm.active)
      .sort(compareAlarmPriority),
  );
  readonly activeAlarmCount = computed(() => this.activeAlarms().length);
  readonly criticalAlarmCount = computed(
    () => this.activeAlarms().filter((alarm) => alarm.type === 'threshold' || alarm.severity === 'critical').length,
  );
  readonly technicalAlarmCount = computed(
    () => this.activeAlarms().filter((alarm) => alarm.type === 'technical').length,
  );
  readonly clearedTodayCount = computed(() => {
    const now = new Date(this.clock());
    return this.alarms().filter((alarm) => alarm.clearedAt !== null && isSameLocalDay(new Date(alarm.clearedAt), now)).length;
  });
  readonly totalMonitors = computed(() => this.monitors().length);
  readonly runningMonitors = computed(() => this.monitors().filter((monitor) => monitor.running).length);
  readonly stoppedMonitors = computed(() => Math.max(0, this.totalMonitors() - this.runningMonitors()));
  readonly latestReceivedAt = computed<number | null>(() => {
    let latest: number | null = null;
    for (const monitor of this.monitors()) {
      const iso = monitor.latest?.receivedAt ?? monitor.lastReceivedAt;
      if (!iso) {
        continue;
      }
      const timestamp = Date.parse(iso);
      if (Number.isFinite(timestamp) && (latest === null || timestamp > latest)) {
        latest = timestamp;
      }
    }
    return latest;
  });
  readonly focusMonitorId = computed<string | null>(() => {
    const alarm = this.activeAlarms()[0];
    if (alarm) {
      return alarm.deviceId;
    }
    return this.monitors()[0]?.deviceId ?? null;
  });

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;

    this.clock.set(Date.now());
    this.clockSubscription = interval(1_000).subscribe(() => this.clock.set(Date.now()));
    this.destroyRef.onDestroy(() => {
      this.clockSubscription?.unsubscribe();
      this.realtime.disconnect();
    });

    this.realtime.events$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((envelope) => {
      this.handleRealtimeEvent(envelope);
    });

    this.realtime.connect();
    this.refresh();
  }

  refresh(): void {
    if (this.refreshing) {
      return;
    }
    this.refreshing = true;
    this.loading.set(true);
    this.error.set(null);

    forkJoin({
      monitors: this.api.getMonitors(),
      alarms: this.api.getAlarms({ state: 'all', limit: 500 }),
    })
      .pipe(
        switchMap(({ monitors, alarms }) => {
          const to = new Date();
          const from = new Date(to.getTime() - HISTORY_WINDOW_MS);
          const historyCalls = monitors.map((monitor) =>
            this.api.getMeasurements(monitor.deviceId, {
              from: from.toISOString(),
              to: to.toISOString(),
              limit: 1000,
            }).pipe(
              map((page) => page.items),
              catchError(() => of<MeasurementView[]>([])),
            ),
          );
          return forkJoin(historyCalls).pipe(map((histories) => ({ monitors, alarms, histories })));
        }),
        finalize(() => {
          this.refreshing = false;
          this.loading.set(false);
        }),
      )
      .subscribe({
        next: ({ monitors, alarms, histories }) => {
          this.monitors.set(monitors);
          this.alarms.set(alarms);
          this.mergeFetchedHistory(monitors, histories);
          this.lastSyncedAt.set(Date.now());
        },
        error: () => {
          this.error.set(GENERIC_ERROR_MESSAGE);
        },
      });
  }

  historyFor(deviceId: string): VitalsPoint[] {
    return this.historyByDevice()[deviceId] ?? [];
  }

  private handleRealtimeEvent(envelope: RealtimeEnvelope): void {
    switch (envelope.type) {
      case 'connected': {
        const syncedAt = this.lastSyncedAt();
        if (syncedAt === null || Date.now() - syncedAt > 1_500) {
          this.refresh();
        }
        break;
      }
      case 'vitals':
        this.applyVitals(envelope.data as VitalsEvent);
        break;
      case 'alarm':
        this.applyAlarm(envelope.data as AlarmRealtimeData);
        break;
      case 'monitor':
        this.applyMonitor(envelope.data as MonitorView);
        break;
      default:
        break;
    }
  }

  private applyVitals(event: VitalsEvent): void {
    let knownDevice = false;
    this.monitors.update((monitors) =>
      monitors.map((monitor) => {
        if (monitor.deviceId !== event.deviceId) {
          return monitor;
        }
        knownDevice = true;
        return {
          ...monitor,
          patientId: event.patientId,
          scenario: event.scenario,
          lastSequence: event.sequence,
          lastReceivedAt: event.receivedAt,
          lastMeasurementAt: event.timestamp,
          latest: {
            sequence: event.sequence,
            timestamp: event.timestamp,
            scenario: event.scenario,
            spo2: event.spo2,
            temperature: event.temperature,
            receivedAt: event.receivedAt,
          },
        };
      }),
    );

    if (!knownDevice) {
      this.refresh();
      return;
    }

    const point: VitalsPoint = {
      timestamp: Date.parse(event.timestamp),
      spo2: event.spo2,
      temperature: event.temperature,
    };
    const cutoff = Date.now() - HISTORY_WINDOW_MS;
    this.historyByDevice.update((history) => {
      const existing = history[event.deviceId] ?? [];
      const next = [...existing, point]
        .filter((item) => item.timestamp >= cutoff)
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-HISTORY_LIMIT);
      return { ...history, [event.deviceId]: next };
    });
  }

  private applyAlarm(event: AlarmRealtimeData): void {
    const alarm = event.alarm;

    this.alarms.update((alarms) => {
      const index = alarms.findIndex((item) => item.alertId === alarm.alertId);
      if (index === -1) {
        return [alarm, ...alarms].slice(0, 200);
      }
      const next = [...alarms];
      next[index] = alarm;
      return next;
    });

    this.monitors.update((monitors) =>
      monitors.map((monitor) => {
        if (monitor.deviceId !== alarm.deviceId) {
          return monitor;
        }
        const others = monitor.activeAlarms.filter((item) => item.alertId !== alarm.alertId);
        const activeAlarms = alarm.active ? [...others, alarm].sort(compareAlarmPriority) : others;
        return { ...monitor, activeAlarms };
      }),
    );
  }

  private applyMonitor(view: MonitorView): void {
    this.monitors.update((monitors) => {
      const exists = monitors.some((monitor) => monitor.deviceId === view.deviceId);
      if (!exists) {
        return [...monitors, view].sort((a, b) => a.deviceId.localeCompare(b.deviceId));
      }
      return monitors.map((monitor) => (monitor.deviceId === view.deviceId ? view : monitor));
    });
  }

  private mergeFetchedHistory(monitors: MonitorView[], histories: MeasurementView[][]): void {
    const cutoff = Date.now() - HISTORY_WINDOW_MS;
    this.historyByDevice.update((current) => {
      const next: Record<string, VitalsPoint[]> = { ...current };
      monitors.forEach((monitor, index) => {
        const fetched: VitalsPoint[] = (histories[index] ?? []).map((item) => ({
          timestamp: Date.parse(item.timestamp),
          spo2: item.spo2,
          temperature: item.temperature,
        }));
        const merged = new Map<number, VitalsPoint>();
        for (const point of [...fetched, ...(next[monitor.deviceId] ?? [])]) {
          merged.set(point.timestamp, point);
        }
        next[monitor.deviceId] = [...merged.values()]
          .filter((point) => point.timestamp >= cutoff)
          .sort((a, b) => a.timestamp - b.timestamp)
          .slice(-HISTORY_LIMIT);
      });
      return next;
    });
  }
}
