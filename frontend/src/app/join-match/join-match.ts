import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, finalize, switchMap } from 'rxjs';
import { firstValidDeckOf, isDeckUnavailable } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { InviteDetails, InviteService } from '../game/invite.service';
import { FactionSummary } from '../game/match';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { FactionTile } from '../ui/faction-tile/faction-tile';
import { Notice } from '../ui/notice/notice';

type JoinMatchError =
  'loadInvite' | 'loadFactions' | 'notFound' | 'ownCode' | 'busy' | 'join' | 'noDeck';

/**
 * The joining player's side of a match against a friend (`/join/:code`), on the faction screen
 * layout: who invites and with which faction, then a tile per faction. Clicking a tile joins with
 * the player's first valid deck of that faction (until the screen gets its own deck pick), which
 * starts the match and opens the table. The host's faction stays allowed (the backend lets both
 * players play the same faction). An unknown or expired code shows a message instead of the tiles.
 */
@Component({
  imports: [FactionTile, LanguageSwitch, Notice, RouterLink],
  selector: 'app-join-match',
  styleUrl: './join-match.css',
  templateUrl: './join-match.html',
})
export class JoinMatch {
  private readonly gameService = inject(GameService);
  private readonly inviteService = inject(InviteService);
  private readonly deckService = inject(DeckService);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);

  private readonly paramMap = toSignal(inject(ActivatedRoute).paramMap);
  /** The invite code from the route (`join/:code`). */
  protected readonly code = computed(() => this.paramMap()?.get('code') ?? '');

  protected readonly texts = this.languageService.texts;
  protected readonly factions = signal<FactionSummary[]>([]);
  /** No answer to the first factions request yet (loading differs from a loaded empty list). */
  protected readonly loadingFactions = signal(true);
  protected readonly invite = signal<InviteDetails | null>(null);
  /** The invite lookup has not answered yet. */
  protected readonly loadingInvite = signal(true);
  /** The faction being joined with; `null` when no join is in flight. */
  protected readonly joiningFactionId = signal<string | null>(null);
  protected readonly joining = computed(() => this.joiningFactionId() !== null);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<JoinMatchError | null>(null);
  protected readonly errorText = computed(() => {
    const t = this.texts().joinMatch;
    switch (this.error()) {
      case 'loadInvite':
        return t.loadInviteFailed;
      case 'loadFactions':
        return t.loadFactionsFailed;
      case 'notFound':
        return t.notFound;
      case 'ownCode':
        return t.ownCode;
      case 'busy':
        return t.busy;
      case 'join':
        return t.joinFailed;
      case 'noDeck':
        return this.texts().decks.noValidDeck;
      default:
        return null;
    }
  });
  /**
   * The host's faction: its id (for the accent) and its name from the faction list in the UI
   * language (the id until it loads).
   */
  protected readonly hostFaction = computed(() => {
    const invite = this.invite();
    if (invite === null) {
      return null;
    }
    const faction = this.factions().find((candidate) => candidate.id === invite.hostFactionId);
    return { id: invite.hostFactionId, name: faction?.name ?? invite.hostFactionId };
  });
  /** The code is gone: nothing to join, only the way back. */
  protected readonly gone = computed(() => this.error() === 'notFound');

  constructor() {
    effect((onCleanup) => {
      const code = this.code();
      const request = untracked(() => this.loadInvite(code));
      onCleanup(() => request.unsubscribe());
    });
    // The first run is the entry request; each later run follows a language change.
    effect((onCleanup) => {
      this.languageService.language();
      const request = untracked(() => this.loadFactions());
      onCleanup(() => request.unsubscribe());
    });
  }

  /** A tile click: joins the invite with a deck of that faction straight away. */
  protected join(factionId: string): void {
    if (this.joining()) {
      return;
    }
    this.error.set(null);
    this.joiningFactionId.set(factionId);
    const code = this.code();
    this.deckService
      .list()
      .pipe(
        firstValidDeckOf(factionId),
        switchMap((deckId) => this.inviteService.join(code, deckId)),
        finalize(() => this.joiningFactionId.set(null)),
      )
      .subscribe({
        next: (match) => {
          // The table takes this response instead of its first GET /current.
          this.gameService.setStartedMatch(match);
          void this.router.navigateByUrl('/match');
        },
        error: (error: unknown) => this.error.set(joinError(error)),
      });
  }

  private loadInvite(code: string): Subscription {
    this.loadingInvite.set(true);
    return this.inviteService
      .details(code)
      .pipe(finalize(() => this.loadingInvite.set(false)))
      .subscribe({
        next: (invite) => this.invite.set(invite),
        error: (error: unknown) => {
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (!isStatus(error, 401)) {
            this.invite.set(null);
            // Only a 404 means the code is gone; a server or network failure may pass on a reload.
            this.error.set(isStatus(error, 404) ? 'notFound' : 'loadInvite');
          }
        },
      });
  }

  private loadFactions(): Subscription {
    return this.gameService.factions().subscribe({
      next: (factions) => {
        this.factions.set(factions);
        this.loadingFactions.set(false);
        if (this.error() === 'loadFactions') {
          this.error.set(null);
        }
      },
      error: (error: unknown) => {
        this.loadingFactions.set(false);
        if (!isStatus(error, 401) && this.error() !== 'notFound') {
          this.factions.set([]);
          this.error.set('loadFactions');
        }
      },
    });
  }
}

/**
 * A failed join: no valid deck of the faction (or the server's `DECK_NOT_FOUND` / `DECK_INVALID`),
 * 422 the player's own code, 404 a code no longer live, 409 a PvP match. Anything else gets the
 * generic message.
 */
function joinError(error: unknown): JoinMatchError | null {
  if (isDeckUnavailable(error)) {
    return 'noDeck';
  }
  if (!(error instanceof HttpErrorResponse)) {
    return 'join';
  }
  switch (error.status) {
    case 422:
      return 'ownCode';
    case 401:
      // Handled by authInterceptor, which redirects to /sign-in.
      return null;
    case 404:
      return 'notFound';
    case 409:
      return 'busy';
    default:
      return 'join';
  }
}

function isStatus(error: unknown, status: number): boolean {
  return error instanceof HttpErrorResponse && error.status === status;
}
