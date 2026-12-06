import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, finalize } from 'rxjs';
import { DeckError, DeckSummary } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { FactionSummary } from '../game/match';
import { RULES } from '../game/rules';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { FactionPicker } from '../ui/faction-picker/faction-picker';
import { Notice } from '../ui/notice/notice';

/** Where a request stands; explicit, because an empty list cannot tell loading from `[]`. */
type LoadState = 'loading' | 'loaded' | 'failed';

/** Why a delete did not happen (a key, not text): the player's last deck, or anything else. */
type DeleteError = 'lastDeck' | 'failed';

/**
 * "My decks": the player's decks with their faction, card count and validity; Edit opens the
 * editor, Delete asks first, and New deck asks for the faction before opening an empty editor.
 */
@Component({
  imports: [FactionPicker, LanguageSwitch, Notice, RouterLink],
  selector: 'app-decks',
  styleUrl: './decks.css',
  templateUrl: './decks.html',
})
export class Decks {
  private readonly deckService = inject(DeckService);
  private readonly gameService = inject(GameService);
  private readonly languageService = inject(LanguageService);
  private readonly router = inject(Router);

  protected readonly texts = this.languageService.texts;
  protected readonly deckSize = RULES.deckSize;

  protected readonly decks = signal<DeckSummary[]>([]);
  protected readonly decksState = signal<LoadState>('loading');

  /** The deck whose row shows the delete confirm step; `null` when none does. */
  protected readonly confirmingId = signal<string | null>(null);
  /** The deck being deleted; `null` when no delete is in flight. */
  protected readonly deletingId = signal<string | null>(null);
  protected readonly deleteError = signal<DeleteError | null>(null);
  protected readonly deleteErrorText = computed(() => {
    switch (this.deleteError()) {
      case 'lastDeck':
        return this.texts().decks.lastDeck;
      case 'failed':
        return this.texts().decks.deleteFailed;
      default:
        return null;
    }
  });

  /** The New deck faction choice: open or not, its factions (localized) and the picked one. */
  protected readonly choosingFaction = signal(false);
  protected readonly factions = signal<FactionSummary[]>([]);
  protected readonly factionsState = signal<LoadState>('loading');
  protected readonly selectedFaction = signal<string | null>(null);

  constructor() {
    this.loadDecks();
    // The factions are localized by the server: (re)load them while the choice is open, on opening
    // and after each language change. Cleanup cancels a stale request.
    effect((onCleanup) => {
      if (!this.choosingFaction()) {
        return;
      }
      this.languageService.language();
      const request = untracked(() => this.loadFactions());
      onCleanup(() => request.unsubscribe());
    });
  }

  /** The faction's name from the dictionary (deck rows carry only the id). */
  protected factionName(factionId: string): string {
    return this.texts().card.faction[factionId] ?? factionId;
  }

  private loadDecks(): void {
    this.deckService.list().subscribe({
      next: (decks) => {
        this.decks.set(decks);
        this.decksState.set('loaded');
      },
      error: (error: unknown) => {
        // A 401 is handled by authInterceptor, which redirects to /sign-in.
        if (!isUnauthorized(error)) {
          this.decksState.set('failed');
        }
      },
    });
  }

  private loadFactions(): Subscription {
    return this.gameService.factions().subscribe({
      next: (factions) => {
        this.factions.set(factions);
        this.factionsState.set('loaded');
      },
      error: (error: unknown) => {
        if (!isUnauthorized(error)) {
          this.factions.set([]);
          this.factionsState.set('failed');
        }
      },
    });
  }

  protected openNewDeck(): void {
    this.factionsState.set('loading');
    this.selectedFaction.set(null);
    this.choosingFaction.set(true);
  }

  protected closeNewDeck(): void {
    this.choosingFaction.set(false);
  }

  protected createDeck(): void {
    const factionId = this.selectedFaction();
    if (factionId !== null) {
      void this.router.navigate(['/decks/new'], { queryParams: { faction: factionId } });
    }
  }

  protected askDelete(id: string): void {
    this.deleteError.set(null);
    this.confirmingId.set(id);
  }

  protected cancelDelete(): void {
    this.confirmingId.set(null);
  }

  protected confirmDelete(id: string): void {
    if (this.deletingId() !== null) {
      return;
    }
    this.deleteError.set(null);
    this.deletingId.set(id);
    this.deckService
      .delete(id)
      .pipe(finalize(() => this.deletingId.set(null)))
      .subscribe({
        next: () => {
          this.confirmingId.set(null);
          this.decks.update((decks) => decks.filter((deck) => deck.id !== id));
        },
        error: (error: unknown) => {
          if (isUnauthorized(error)) {
            return;
          }
          this.confirmingId.set(null);
          if (error instanceof HttpErrorResponse && error.status === 404) {
            // Already gone (e.g. deleted in another tab): the list just catches up.
            this.decks.update((decks) => decks.filter((deck) => deck.id !== id));
            return;
          }
          const code = (
            error instanceof HttpErrorResponse ? (error.error as DeckError | null) : null
          )?.code;
          this.deleteError.set(code === 'LAST_DECK' ? 'lastDeck' : 'failed');
        },
      });
  }
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 401;
}
