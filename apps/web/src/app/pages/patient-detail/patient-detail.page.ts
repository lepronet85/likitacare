import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { bedLabel } from '../../core/format';
import { MonitorStore } from '../../core/monitor-store.service';

@Component({
  selector: 'app-patient-detail-page',
  imports: [RouterLink],
  template: `
    <section class="page">
      <header class="page__head">
        <div>
          <h1>Détail patient · {{ bed() }}</h1>
          <p>Moniteur {{ deviceId() }}</p>
        </div>
        <a class="back-link" routerLink="/moniteurs">← Retour à la vue d'ensemble</a>
      </header>
      <div class="placeholder">
        <p>Le détail patient (courbes, seuils, journal, acquittement) est en cours d'implémentation.</p>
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
export class PatientDetailPage {
  readonly deviceId = input.required<string>();
  private readonly store = inject(MonitorStore);
  protected readonly bed = computed(() => bedLabel(this.deviceId()));

  constructor() {
    this.store.start();
  }
}
