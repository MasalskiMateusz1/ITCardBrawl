import { Component, computed, input } from '@angular/core';
import { CardBack } from '../../ui/card-back/card-back';

/**
 * The opponent's hand along the top edge of the board: one card back per card in hand (`count`),
 * overlapping just enough for the whole hand to fit the row, like the player's hand below. The last
 * `landing` backs stay hidden while the draws that bring them still fly in from the deck (see
 * `FxPlayer.landingBacks`). Decorative: the status panel names the count for assistive tech.
 */
@Component({
  imports: [CardBack],
  selector: 'app-opponent-hand',
  styleUrl: './opponent-hand.css',
  template: `
    <ul class="backs" [style.--n]="backs().length">
      @for (back of backs(); track back) {
        <li class="hand-back" [style.visibility]="back >= shown() ? 'hidden' : null">
          <app-card-back />
        </li>
      }
    </ul>
  `,
  host: { 'aria-hidden': 'true' },
})
export class OpponentHand {
  readonly count = input.required<number>();
  readonly landing = input(0);

  protected readonly backs = computed(() =>
    Array.from({ length: this.count() }, (_, index) => index),
  );
  /** How many backs show: the hand without the ones still flying in. */
  protected readonly shown = computed(() => this.count() - this.landing());
}
