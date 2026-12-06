import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, finalize } from 'rxjs';
import { DeckSummary, isDeckUnavailable } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { InviteDetails, InviteService } from '../game/invite.service';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { DeckList } from '../ui/deck-list/deck-list';
import { Notice } from '../ui/notice/notice';

type JoinMatchError =
  'loadInvite' | 'loadDecks' | 'notFound' | 'ownCode' | 'busy' | 'join' | 'deckUnavailable';

/**
 * The joining player's side of a match against a friend (`/join/:code`), on the faction screen
 * layout: who invites and with which faction, then the player's decks. Clicking one joins with it,
 * which starts the match and opens the table. Any deck is allowed, also one of the host's faction
 * (the backend lets both players play the same faction). An unknown or expired code shows a
 * message instead of the decks.
 */
@Component({
  imports: [DeckList, LanguageSwitch, Notice, RouterLink],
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
  protected readonly decks = signal<DeckSummary[]>([]);
  /** No answer to the deck list request yet (loading differs from a loaded empty list). */
  protected readonly loadingDecks = signal(true);
  protected readonly invite = signal<InviteDetails | null>(null);
  /** The invite lookup has not answered yet. */
  protected readonly loadingInvite = signal(true);
  /** The deck being joined with; `null` when no join is in flight. */
  protected readonly joiningDeckId = signal<string | null>(null);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<JoinMatchError | null>(null);
  protected readonly errorText = computed(() => {
    const t = this.texts().joinMatch;
    switch (this.error()) {
      case 'loadInvite':
        return t.loadInviteFailed;
      case 'loadDecks':
        return this.texts().deckList.loadFailed;
      case 'notFound':
        return t.notFound;
      case 'ownCode':
        return t.ownCode;
      case 'busy':
        return t.busy;
      case 'join':
        return t.joinFailed;
      case 'deckUnavailable':
        return this.texts().deckList.unavailable;
      default:
        return null;
    }
  });
  /** The host's faction: its id (for the accent) and its name from the dictionary. */
  protected readonly hostFaction = computed(() => {
    const invite = this.invite();
    if (invite === null) {
      return null;
    }
    const id = invite.hostFactionId;
    return { id, name: this.texts().card.faction[id] ?? id };
  });
  /** The code is gone: nothing to join, only the way back. */
  protected readonly gone = computed(() => this.error() === 'notFound');

  constructor() {
    effect((onCleanup) => {
      const code = this.code();
      const request = untracked(() => this.loadInvite(code));
      onCleanup(() => request.unsubscribe());
    });
    this.loadDecks();
  }

  /** A deck pick: joins the invite with that deck straight away. */
  protected join(deckId: string): void {
    if (this.joiningDeckId() !== null) {
      return;
    }
    this.error.set(null);
    this.joiningDeckId.set(deckId);
    this.inviteService
      .join(this.code(), deckId)
      .pipe(finalize(() => this.joiningDeckId.set(null)))
      .subscribe({
        next: (match) => {
          // The table takes this response instead of its first GET /current.
          this.gameService.setStartedMatch(match);
          void this.router.navigateByUrl('/match');
        },
        error: (error: unknown) => {
          this.error.set(joinError(error));
          if (isDeckUnavailable(error)) {
            this.refreshDecks();
          }
        },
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

  private loadDecks(): void {
    this.deckService
      .list()
      .pipe(finalize(() => this.loadingDecks.set(false)))
      .subscribe({
        next: (decks) => this.decks.set(decks),
        error: (error: unknown) => {
          // A gone code keeps its own message; a 401 is handled by authInterceptor.
          if (!isStatus(error, 401) && this.error() !== 'notFound') {
            this.error.set('loadDecks');
          }
        },
      });
  }
}

/**
 * A failed join: the server's `DECK_NOT_FOUND` / `DECK_INVALID` (the picked deck went away or
 * broke), 422 the player's own code, 404 a code no longer live, 409 a PvP match. Anything else
 * gets the generic message.
 */
function joinError(error: unknown): JoinMatchError | null {
  if (isDeckUnavailable(error)) {
    return 'deckUnavailable';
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
