import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { DeckSummary, isDeckUnavailable } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { DeckList } from '../ui/deck-list/deck-list';
import { Notice } from '../ui/notice/notice';

type NewMatchError = 'loadDecks' | 'startMatch' | 'deckUnavailable';

/**
 * Where the deck list request stands. Explicit, because an empty list alone can't tell a request
 * still on the way from a server that answered `[]`.
 */
type DecksState = 'loading' | 'loaded' | 'failed';

/**
 * The deck select screen (on the FactionSelect.dc.html layout): the player's decks, and a click on
 * one starts a match against the computer with it.
 */
@Component({
  imports: [RouterLink, DeckList, LanguageSwitch, Notice],
  selector: 'app-new-match',
  styleUrl: './new-match.css',
  templateUrl: './new-match.html',
})
export class NewMatch {
  private readonly gameService = inject(GameService);
  private readonly deckService = inject(DeckService);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);

  protected readonly texts = this.languageService.texts;
  protected readonly decks = signal<DeckSummary[]>([]);
  protected readonly decksState = signal<DecksState>('loading');
  /** The deck whose match is starting; `null` when no start is in flight. */
  protected readonly startingDeckId = signal<string | null>(null);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<NewMatchError | null>(null);
  protected readonly errorText = computed(() => {
    switch (this.error()) {
      case 'loadDecks':
        return this.texts().deckList.loadFailed;
      case 'startMatch':
        return this.texts().newMatch.startFailed;
      case 'deckUnavailable':
        return this.texts().deckList.unavailable;
      default:
        return null;
    }
  });

  constructor() {
    // Deck names are the player's own and faction names come from the dictionary, so a language
    // change needs no refetch.
    this.deckService.list().subscribe({
      next: (decks) => {
        this.decks.set(decks);
        this.decksState.set('loaded');
      },
      error: (error: unknown) => {
        // A 401 is handled by authInterceptor, which redirects to /sign-in.
        if (!(error instanceof HttpErrorResponse && error.status === 401)) {
          this.decksState.set('failed');
          this.error.set('loadDecks');
        }
      },
    });
  }

  protected start(deckId: string): void {
    if (this.startingDeckId() !== null) {
      return;
    }
    this.error.set(null);
    this.startingDeckId.set(deckId);
    this.gameService
      .startMatch(deckId)
      .pipe(finalize(() => this.startingDeckId.set(null)))
      .subscribe({
        next: (match) => {
          // The table takes this response instead of its first GET /current.
          this.gameService.setStartedMatch(match);
          void this.router.navigateByUrl('/match');
        },
        error: (error: unknown) => {
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (isDeckUnavailable(error)) {
            this.error.set('deckUnavailable');
            this.refreshDecks();
          } else if (!(error instanceof HttpErrorResponse && error.status === 401)) {
            this.error.set('startMatch');
          }
        },
      });
  }

  /**
   * After the server refused the picked deck (deleted or broken meanwhile, e.g. in another tab), a
   * quiet reload of the list: the notice stays, and a failed reload keeps the list as it was.
   */
  private refreshDecks(): void {
    this.deckService.list().subscribe({
      next: (decks) => this.decks.set(decks),
      error: () => undefined,
    });
  }
}
