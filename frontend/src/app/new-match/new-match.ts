import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, finalize, switchMap } from 'rxjs';
import { firstValidDeckOf, isDeckUnavailable } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { LanguageSwitch } from '../i18n/language-switch';
import { FactionSummary } from '../game/match';
import { LanguageService } from '../i18n/language.service';
import { FactionTile } from '../ui/faction-tile/faction-tile';
import { Notice } from '../ui/notice/notice';

type NewMatchError = 'loadFactions' | 'startMatch' | 'noDeck';

/**
 * Where the factions request stands. Explicit, because an empty list alone can't tell a request
 * still on the way from a server that answered `[]`.
 */
type FactionsState = 'loading' | 'loaded' | 'failed';

/**
 * The faction select screen (FactionSelect.dc.html): each faction is a tile that starts a match
 * against the computer on one click, with the player's first valid deck of that faction (until the
 * screen gets its own deck pick).
 */
@Component({
  imports: [RouterLink, FactionTile, LanguageSwitch, Notice],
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
  protected readonly factions = signal<FactionSummary[]>([]);
  /**
   * `loading` only until the first answer: a refetch after a language change keeps the current
   * tiles (or error) on screen until its answer replaces them.
   */
  protected readonly factionsState = signal<FactionsState>('loading');
  /** The faction whose match is starting; `null` when no start is in flight. */
  protected readonly startingFactionId = signal<string | null>(null);
  protected readonly starting = computed(() => this.startingFactionId() !== null);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<NewMatchError | null>(null);
  protected readonly errorText = computed(() => {
    switch (this.error()) {
      case 'loadFactions':
        return this.texts().newMatch.loadFactionsFailed;
      case 'startMatch':
        return this.texts().newMatch.startFailed;
      case 'noDeck':
        return this.texts().decks.noValidDeck;
      default:
        return null;
    }
  });

  constructor() {
    // The first run is the entry request; each later run follows a language change.
    // Cleanup cancels a request still in flight, so a stale response cannot overwrite a newer one.
    effect((onCleanup) => {
      this.languageService.language();
      const request = untracked(() => this.loadFactions());
      onCleanup(() => request.unsubscribe());
    });
  }

  private loadFactions(): Subscription {
    return this.gameService.factions().subscribe({
      next: (factions) => {
        this.factions.set(factions);
        this.factionsState.set('loaded');
        if (this.error() === 'loadFactions') {
          this.error.set(null);
        }
      },
      error: (error: unknown) => {
        // A 401 is handled by authInterceptor, which redirects to /sign-in.
        if (!(error instanceof HttpErrorResponse && error.status === 401)) {
          // Drop factions from an earlier load so they aren't shown in the old language next to the error.
          this.factions.set([]);
          this.factionsState.set('failed');
          this.error.set('loadFactions');
        }
      },
    });
  }

  protected start(factionId: string): void {
    if (this.starting()) {
      return;
    }
    this.error.set(null);
    this.startingFactionId.set(factionId);
    this.deckService
      .list()
      .pipe(
        firstValidDeckOf(factionId),
        switchMap((deckId) => this.gameService.startMatch(deckId)),
        finalize(() => this.startingFactionId.set(null)),
      )
      .subscribe({
        next: (match) => {
          // The table takes this response instead of its first GET /current.
          this.gameService.setStartedMatch(match);
          void this.router.navigateByUrl('/match');
        },
        error: (error: unknown) => {
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (isDeckUnavailable(error)) {
            this.error.set('noDeck');
          } else if (!(error instanceof HttpErrorResponse && error.status === 401)) {
            this.error.set('startMatch');
          }
        },
      });
  }
}
