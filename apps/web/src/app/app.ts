import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { AlarmSoundService } from './core/alarm-sound.service';
import { formatHeaderClock } from './core/format';
import { MonitorStore } from './core/monitor-store.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly store = inject(MonitorStore);
  protected readonly sound = inject(AlarmSoundService);
  private readonly router = inject(Router);

  protected readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly clockLabel = computed(() => formatHeaderClock(this.store.clock()));

  protected readonly connectionLabel = computed(() => {
    switch (this.store.connection()) {
      case 'connected':
        return { state: 'connected', text: 'Live · connecté' };
      case 'connecting':
        return { state: 'connecting', text: 'Connexion…' };
      case 'reconnecting':
        return { state: 'reconnecting', text: 'Reconnexion…' };
      default:
        return { state: 'disconnected', text: 'Hors ligne' };
    }
  });

  protected readonly detailLink = computed<readonly [string, string]>(() => {
    const id = this.store.focusMonitorId() ?? 'MON-001';
    return ['/patients', id] as const;
  });

  protected readonly isOverviewActive = computed(() => this.currentUrl().startsWith('/moniteurs'));
  protected readonly isDetailActive = computed(() => this.currentUrl().startsWith('/patients'));
  protected readonly isAlarmsActive = computed(() => this.currentUrl().startsWith('/alarmes'));

  constructor() {
    this.store.start();
  }
}
