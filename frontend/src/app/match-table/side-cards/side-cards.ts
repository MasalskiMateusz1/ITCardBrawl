import { Component, computed, input } from '@angular/core';
import { CardBack } from '../../ui/card-back/card-back';

/** Card backs drawn on the pile: enough to read as a stack, never more than the deck holds. */
const PILE_LAYERS = 3;

/**
 * A side's deck pile in its status column, with its count. Decorative: the status panel names the
 * same count for assistive tech. The opponent's hand sits along the top edge of the board
 * (opponent-hand/).
 */
@Component({
  imports: [CardBack],
  selector: 'app-side-cards',
  styleUrl: './side-cards.css',
  templateUrl: './side-cards.html',
  host: { 'aria-hidden': 'true' },
})
export class SideCards {
  readonly deckCount = input.required<number>();

  protected readonly pileLayers = computed(() =>
    Array.from({ length: Math.min(PILE_LAYERS, this.deckCount()) }, (_, index) => index),
  );
}
