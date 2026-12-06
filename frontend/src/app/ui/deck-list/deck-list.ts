import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DeckSummary } from '../../game/deck';
import { RULES } from '../../game/rules';
import { LanguageService } from '../../i18n/language.service';

/**
 * The deck pick of every match start (new match, play a friend, join, rematch): one button per deck
 * of the player with its name, faction accent and card count; a click emits `picked` and the screen
 * starts its action. Invalid decks are disabled with a hint, every deck while a pick is in flight
 * (`busyDeckId`, whose pill shows `busyLabel`). A link to My decks sits under the list.
 */
@Component({
  imports: [RouterLink],
  selector: 'app-deck-list',
  styleUrl: './deck-list.css',
  templateUrl: './deck-list.html',
})
export class DeckList {
  protected readonly texts = inject(LanguageService).texts;
  protected readonly deckSize = RULES.deckSize;

  readonly decks = input.required<DeckSummary[]>();
  /** The deck whose action is in flight; `null` when none is. */
  readonly busyDeckId = input<string | null>(null);
  /** The screen's action on each valid deck's pill, e.g. "Graj". */
  readonly action = input.required<string>();
  /** The picked deck's pill while its action is in flight, e.g. "Rozpoczynanie…". */
  readonly busyLabel = input.required<string>();

  readonly picked = output<string>();

  protected readonly busy = computed(() => this.busyDeckId() !== null);

  /** The faction's name from the dictionary (deck summaries carry only the id). */
  protected factionName(factionId: string): string {
    return this.texts().card.faction[factionId] ?? factionId;
  }

  /** The pill's text, which also names the deck's button. */
  protected pillText(deck: DeckSummary): string {
    return this.busyDeckId() === deck.id ? this.busyLabel() : this.action();
  }

  protected pick(deck: DeckSummary): void {
    if (deck.valid && !this.busy()) {
      this.picked.emit(deck.id);
    }
  }
}
