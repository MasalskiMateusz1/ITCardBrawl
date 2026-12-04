import { Component, computed, inject, input } from '@angular/core';
import { CardFaceView, CardType, FactionSummary } from '../../game/match';
import { RULES } from '../../game/rules';
import { LanguageService } from '../../i18n/language.service';
import { Messages } from '../../i18n/messages';
import { Card } from '../card/card';

/** What a showcase `app-card` renders, already localized. */
type ShowcaseCard = {
  cardId: string;
  faction: string;
  type: CardType;
  name: string;
  cost: number;
  attack: number | null;
  health: number | null;
  keyword: string | null;
  ability: string | null;
  text: string;
  effects: string[];
  duration: number | null;
};

/**
 * A faction tile (FactionSelect.dc.html F:33-56): the faction's name in its accent with an optional
 * action pill, its description, keyword chips, the deck line and three showcase cards. The tile is the
 * `<button>` itself (`<button appFactionTile>`), so the screen binds `(click)` and the tile stays a
 * single focusable control. The showcase is hidden from assistive tech; the accessible name carries
 * the action.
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
    '[disabled]': 'disabled()',
  },
})
export class FactionTile {
  protected readonly texts = inject(LanguageService).texts;
  protected readonly rules = RULES;

  readonly faction = input.required<FactionSummary>();
  /**
   * The pill's text when idle, e.g. "Dołącz". Without it the pill shows only while the action is in
   * flight (`busyLabel`): on /new-match the click itself starts the match, so an idle pill adds nothing.
   */
  readonly pillLabel = input<string | null>(null);
  /** The button's accessible name, e.g. "Zagraj jako Developerzy". */
  readonly accessibleName = input.required<string>();
  readonly disabled = input(false);
  /** Shown in the pill instead of `pillLabel` while this tile's action is in flight. */
  readonly busyLabel = input<string | null>(null);

  /** The first showcase card in full, the rest compact. */
  protected readonly showcase = computed(() => {
    const texts = this.texts();
    const [full, ...compact] = this.faction().showcase.map((card) => showcaseCard(card, texts));
    return { full: full ?? null, compact };
  });
}

/** The keyword line names the card's own ability keyword, as on a hand card. */
function showcaseCard(card: CardFaceView, texts: Messages): ShowcaseCard {
  return {
    cardId: card.cardId,
    faction: card.faction,
    type: card.type,
    name: card.name,
    cost: card.cost,
    attack: card.attack,
    health: card.health,
    keyword: card.ability ? texts.matchTable.keyword[card.ability.keyword] : null,
    ability: card.ability?.text ?? null,
    text: card.text,
    effects: card.effects.map((effect) => effect.text),
    duration: card.duration,
  };
}
