import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-sparkline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      class="sparkline"
      viewBox="0 0 100 24"
      preserveAspectRatio="none"
      role="img"
      [attr.aria-label]="ariaLabel()"
    >
      @if (linePoints()) {
        <polyline
          [attr.points]="linePoints()"
          fill="none"
          [attr.stroke]="color()"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          vector-effect="non-scaling-stroke"
        />
      } @else {
        <line
          x1="0"
          y1="12"
          x2="100"
          y2="12"
          [attr.stroke]="color()"
          stroke-width="1"
          stroke-dasharray="3 4"
          opacity="0.35"
          vector-effect="non-scaling-stroke"
        />
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      flex: 1 1 auto;
    }
    .sparkline {
      display: block;
      width: 100%;
      height: 24px;
      overflow: visible;
    }
  `,
})
export class SparklineComponent {
  readonly points = input<number[]>([]);
  readonly color = input('var(--color-chart-spo2)');
  readonly ariaLabel = input('Tendance sur les 60 dernières secondes');

  protected readonly linePoints = computed(() => {
    const values = this.points();
    if (values.length < 2) {
      return '';
    }
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (max - min < 1) {
      min -= 1;
      max += 1;
    }
    const padding = (max - min) * 0.12;
    min -= padding;
    max += padding;
    const height = 24;
    return values
      .map((value, index) => {
        const x = (index / (values.length - 1)) * 100;
        const y = height - ((value - min) / (max - min)) * height;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ');
  });
}
