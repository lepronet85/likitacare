import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import {
  alarmDisplayMessage,
  alarmElapsed,
  bedLabel,
  parameterLabel,
} from '../../core/format';
import type { AlarmView } from '../../core/models';

const REASONS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'examined', label: 'Patient examiné, en attente de prise en charge' },
  { key: 'sensor', label: 'Capteur repositionné ou remplacé' },
  { key: 'false-alarm', label: 'Fausse alerte (mouvement, capteur mal posé)' },
  { key: 'other', label: 'Autre' },
];

@Component({
  selector: 'app-ack-alarm-modal',
  templateUrl: './ack-alarm-modal.component.html',
  styleUrl: './ack-alarm-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AckAlarmModalComponent {
  readonly alarm = input.required<AlarmView>();
  readonly now = input<number>(Date.now());
  readonly pending = input(false);
  readonly error = input<string | null>(null);

  readonly cancel = output<void>();
  readonly confirm = output<{ acknowledgedBy: string; reason: string }>();

  protected readonly reasons = REASONS;
  protected readonly caregiver = signal('');
  protected readonly selectedReason = signal<string | null>(null);
  protected readonly details = signal('');

  protected readonly bed = computed(() => bedLabel(this.alarm().deviceId));
  protected readonly title = computed(
    () => `Acquitter l'alarme ${parameterLabel(this.alarm().parameter).toLowerCase()} · ${this.bed()}`,
  );
  protected readonly summary = computed(
    () => `${alarmDisplayMessage(this.alarm())} · depuis ${alarmElapsed(this.alarm(), this.now())}`,
  );
  protected readonly canSubmit = computed(() => {
    if (this.pending()) {
      return false;
    }
    const caregiver = this.caregiver().trim();
    const reason = this.selectedReason();
    if (caregiver.length === 0 || reason === null) {
      return false;
    }
    if (reason === 'other' && this.details().trim().length === 0) {
      return false;
    }
    return true;
  });

  protected onCaregiverInput(event: Event): void {
    this.caregiver.set((event.target as HTMLInputElement).value);
  }

  protected onDetailsInput(event: Event): void {
    this.details.set((event.target as HTMLTextAreaElement).value);
  }

  protected selectReason(key: string): void {
    this.selectedReason.set(key);
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.pending()) {
      this.cancel.emit();
    }
  }

  protected onEscape(): void {
    if (!this.pending()) {
      this.cancel.emit();
    }
  }

  protected submit(): void {
    if (!this.canSubmit()) {
      return;
    }
    const reasonKey = this.selectedReason();
    if (reasonKey === null) {
      return;
    }
    const label = REASONS.find((reason) => reason.key === reasonKey)?.label ?? 'Autre';
    const details = this.details().trim();
    const reason = reasonKey === 'other' ? details : details.length > 0 ? `${label} — ${details}` : label;
    this.confirm.emit({ acknowledgedBy: this.caregiver().trim(), reason });
  }
}
