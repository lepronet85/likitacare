import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MonitorStore } from '../../core/monitor-store.service';

@Component({
  selector: 'app-alarms-page',
  imports: [RouterLink],
  template: `
    <section class="page">
      <header class="page__head">
        <div>
          <h1>Alarmes et seuils</h1>
          <p>Historique des alarmes, acquittement et seuils par moniteur</p>
        </div>
        <a class="back-link" routerLink="/moniteurs">← Retour à la vue d'ensemble</a>
      </header>
      <div class="placeholder">
        <p>L'écran des alarmes et des seuils est en cours d'implémentation.</p>
      </div>
    </section>
  `,
  styles: `
    :host { display: block; }
    .page__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
    h1 { margin: 0 0 6px; font-size: 24px; font-weight: 700; }
    p { margin: 0; font-size: 14px; color: var(--color-text-muted); }
    .back-link { font-size: 13px; font-weight: 500; color: var(--color-primary); }
    .placeholder { padding: 32px; border: 1px dashed var(--color-border); border-radius: 12px; background: var(--color-surface); color: var(--color-text-muted); font-size: 14px; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AlarmsPage {
  private readonly store = inject(MonitorStore);

  constructor() {
    this.store.start();
  }
}
