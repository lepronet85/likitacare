import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { MonitorTone } from '../../core/monitor-status';

@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="badge" [attr.data-tone]="tone()">
      @switch (tone()) {
        @case ('alarm') {
          <svg class="badge__icon" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 1.5 15 14H1L8 1.5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
            <path d="M8 5.5v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            <circle cx="8" cy="11.8" r="0.9" fill="currentColor" />
          </svg>
        }
        @case ('technical') {
          <svg class="badge__icon" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
            <path d="M8 4.6v4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            <circle cx="8" cy="11.4" r="0.9" fill="currentColor" />
          </svg>
        }
        @case ('stopped') {
          <svg class="badge__icon" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
            <path d="M6 5.6v4.8M10 5.6v4.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        }
        @case ('neutral') {
          <svg class="badge__icon" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.5" />
            <path d="M8 4.8v3.6l2.2 1.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        }
        @default {
          <span class="badge__dot" aria-hidden="true"></span>
        }
      }
      <span>{{ label() }}</span>
    </span>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-shrink: 0;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: var(--radius-pill);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.2;
      white-space: nowrap;
    }
    .badge[data-tone='ok'] {
      background: var(--color-stable-soft);
      color: var(--color-stable);
    }
    .badge[data-tone='alarm'] {
      background: var(--color-alarm);
      color: #ffffff;
    }
    .badge[data-tone='technical'] {
      background: var(--color-technical-soft);
      color: #8a5300;
    }
    .badge[data-tone='stopped'] {
      background: var(--color-stopped-soft);
      color: var(--color-stopped);
    }
    .badge[data-tone='neutral'] {
      background: var(--color-stopped-soft);
      color: var(--color-text-muted);
    }
    .badge__dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
    }
    .badge__icon {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }
  `,
})
export class StatusBadgeComponent {
  readonly tone = input.required<MonitorTone>();
  readonly label = input.required<string>();
}
