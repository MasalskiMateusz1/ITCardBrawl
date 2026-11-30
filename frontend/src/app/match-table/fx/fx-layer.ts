import { Component, input } from '@angular/core';
import { Point, arcPath } from './geometry';

/**
 * One transient element the FX overlay draws, in screen px. `arc` is a path along the arc from
 * `from` to `to` (the geometry the aim arrow uses). `key` tells two sprites apart.
 */
export type FxSprite = { key: string; kind: 'arc'; from: Point; to: Point };

/**
 * The table's FX overlay: what `FxPlayer.overlay` holds, drawn above the aim arrow and below the
 * floating numbers. Fixed to the viewport, click-through and hidden from assistive tech: the
 * battle log is the accessible record of the moves.
 */
@Component({
  selector: 'app-fx-layer',
  styleUrl: './fx-layer.css',
  templateUrl: './fx-layer.html',
  host: { 'aria-hidden': 'true' },
})
export class FxLayer {
  readonly sprites = input<FxSprite[]>([]);

  protected arc(sprite: FxSprite): string {
    return arcPath(sprite.from, sprite.to);
  }
}
