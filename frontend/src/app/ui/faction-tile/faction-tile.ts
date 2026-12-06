import { Component, computed, inject, input } from '@angular/core';
import { FactionSummary } from '../../game/match';
import { LanguageService } from '../../i18n/language.service';
import { Card } from '../card/card';

/**
 * A mini faction tile: the new-match faction tile (FactionSelect.dc.html F:33-56) scaled down for
 * the New deck choice on My decks. The faction's name in its accent with an action pill, its
 * description, keyword chips and its headline showcase card, over the faction's art. The tile is
 * the `<button>` itself (`<button appFactionTile>`), so the screen binds `(click)` and the tile
 * stays a single focusable control; the card is hidden from assistive tech.
 */
@Component({
  imports: [Card],
  selector: 'button[appFactionTile]',
  styleUrl: './faction-tile.css',
  templateUrl: './faction-tile.html',
  host: {
    type: 'button',
    class: 'faction-tile',
    '[attr.data-faction]': 'faction().id',
    '[attr.aria-label]': 'accessibleName()',
  },
})
export class FactionTile {
  private readonly texts = inject(LanguageService).texts;

  readonly faction = input.required<FactionSummary>();
  /** The pill's text, e.g. "Złóż talię". */
  readonly pillLabel = input.required<string>();
  /** The button's accessible name, e.g. "Złóż talię: Developerzy". */
  readonly accessibleName = input.required<string>();

  /** The faction's first showcase card, with its keyword line localized as on a hand card. */
  protected readonly card = computed(() => {
    const card = this.faction().showcase[0];
    if (!card) {
      return null;
    }
    return {
      ...card,
      keyword: card.ability ? this.texts().matchTable.keyword[card.ability.keyword] : null,
    };
  });
}
