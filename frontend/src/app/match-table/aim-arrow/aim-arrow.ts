import { Component, computed, input } from '@angular/core';
import { Point, arcPath } from '../fx/geometry';

/** A point on screen (px). */
export type AimPoint = Point;

/**
 * The attack aim: a dashed arc from the attacker's card (`from`) to the pointer or the target it is
 * locked on (`to`, screen px), ending in a reticle that grows and lights up while `locked` (over a
 * legal target) and stays muted otherwise. A full-viewport overlay, click-through so the table can
 * hit-test under it, and hidden from assistive tech: the target buttons' names carry the meaning.
 */
@Component({
  selector: 'app-aim-arrow',
  styleUrl: './aim-arrow.css',
  template: `
    <svg>
      <path class="under" [attr.d]="path()" />
      <path class="line" [attr.d]="path()" />
      <circle class="origin" r="6" [attr.cx]="from().x" [attr.cy]="from().y" />
      <g [attr.transform]="'translate(' + to().x + ' ' + to().y + ')'">
        <g class="reticle" [class.locked]="locked()">
          <circle r="16" />
          <path d="M -7 -7 L 7 7 M 7 -7 L -7 7" />
        </g>
      </g>
    </svg>
  `,
  host: { 'aria-hidden': 'true', '[class.locked]': 'locked()' },
})
export class AimArrow {
  readonly from = input.required<AimPoint>();
  readonly to = input.required<AimPoint>();
  readonly locked = input(false);

  /** A quadratic arc whose control point sits above the midpoint, so the arrow bends upwards. */
  protected readonly path = computed(() => arcPath(this.from(), this.to()));
}
