import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { DeckSummary, isDeckUnavailable } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { Invite, InviteService } from '../game/invite.service';
import { MatchView } from '../game/match';
import { MatchTransport } from '../game/match-transport';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { DeckList } from '../ui/deck-list/deck-list';
import { Notice } from '../ui/notice/notice';

type PlayFriendError = 'loadDecks' | 'create' | 'cancel' | 'busy' | 'deckUnavailable';

/** Where the lobby's message about the end of an invite comes from (`/?invite=…`). */
export type InviteEnd = 'expired' | 'cancelled';

/**
 * The host's side of a match against a friend, laid out like the deck select screen: clicking one
 * of the player's decks creates the invite with it (a code and a `/join/<code>` link), then the
 * screen shows the invite and waits. A reload restores the live invite (GET /api/invites/current).
 * While waiting the screen listens on the match transport: the push of the new match, once the
 * friend joins, opens the table. The invite's expiry or a cancel returns to the lobby with a message.
 */
@Component({
  imports: [DeckList, LanguageSwitch, Notice, RouterLink],
  selector: 'app-play-friend',
  styleUrl: './play-friend.css',
  templateUrl: './play-friend.html',
})
export class PlayFriend {
  private readonly gameService = inject(GameService);
  private readonly inviteService = inject(InviteService);
  private readonly deckService = inject(DeckService);
  private readonly transport = inject(MatchTransport);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);
  private readonly document = inject(DOCUMENT);

  protected readonly texts = this.languageService.texts;
  protected readonly decks = signal<DeckSummary[]>([]);
  /** No answer to the deck list request yet (loading differs from a loaded empty list). */
  protected readonly loadingDecks = signal(true);
  protected readonly invite = signal<Invite | null>(null);
  /**
   * The faction name of the invite's deck (also after a reload: the restored invite carries the
   * faction id), from the dictionary, so it follows the language.
   */
  protected readonly inviteFactionName = computed(() => {
    const invite = this.invite();
    return invite === null ? '' : (this.texts().card.faction[invite.factionId] ?? invite.factionId);
  });
  /** The host's live invite is being looked up (on entry): nothing to choose yet. */
  protected readonly restoring = signal(true);
  /** The deck the invite is being created with; `null` when no create is in flight. */
  protected readonly creatingDeckId = signal<string | null>(null);
  /** A cancel request is in flight. */
  protected readonly working = signal(false);
  protected readonly copied = signal(false);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<PlayFriendError | null>(null);
  protected readonly errorText = computed(() => {
    const t = this.texts().playFriend;
    switch (this.error()) {
      case 'loadDecks':
        return this.texts().deckList.loadFailed;
      case 'create':
        return t.createFailed;
      case 'cancel':
        return t.cancelFailed;
      case 'busy':
        return t.busy;
      case 'deckUnavailable':
        return this.texts().deckList.unavailable;
      default:
        return null;
    }
  });
  /** The link the friend opens: the join screen with the code. */
  protected readonly link = computed(() => {
    const invite = this.invite();
    return invite === null ? '' : `${this.document.location.origin}/join/${invite.code}`;
  });
  /** When the invite stops working, as a local time in the UI language. */
  protected readonly validUntil = computed(() => {
    const invite = this.invite();
    return invite === null
      ? ''
      : new Date(invite.expiresAt).toLocaleTimeString(this.languageService.language(), {
          hour: '2-digit',
          minute: '2-digit',
        });
  });
  /** The clipboard API exists only in secure contexts; elsewhere the link is selected by hand. */
  protected readonly canCopy =
    typeof this.document.defaultView?.navigator.clipboard?.writeText === 'function';

  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Ends the invite requests with the screen: an answer arriving after the player left would start
   * an expiry timer nothing clears, which later sends them to the lobby from any screen.
   */
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // The friend's join pushes the new match to the host: open the table with it.
    this.transport.views.pipe(takeUntilDestroyed()).subscribe(({ view }) => this.onView(view));
    this.restore();
    this.loadDecks();
    this.destroyRef.onDestroy(() => this.clearExpiry());
  }

  /** A deck pick: creates the invite with that deck straight away. */
  protected create(deckId: string): void {
    if (this.creatingDeckId() !== null) {
      return;
    }
    this.error.set(null);
    this.creatingDeckId.set(deckId);
    this.inviteService
      .create(deckId)
      .pipe(
        finalize(() => this.creatingDeckId.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (invite) => this.waitFor(invite),
        error: (error: unknown) => {
          if (isDeckUnavailable(error)) {
            this.error.set('deckUnavailable');
            this.refreshDecks();
          } else if (isStatus(error, 409)) {
            this.error.set('busy');
          } else if (!isStatus(error, 401)) {
            // A 401 is handled by authInterceptor, which redirects to /sign-in.
            this.error.set('create');
          }
        },
      });
  }

  protected cancel(): void {
    const invite = this.invite();
    if (invite === null) {
      return;
    }
    this.error.set(null);
    this.working.set(true);
    this.inviteService
      .cancel(invite.code)
      .pipe(finalize(() => this.working.set(false)))
      .subscribe({
        next: () => this.leave('cancelled'),
        error: (error: unknown) => {
          if (isStatus(error, 404)) {
            // Already gone: it expired meanwhile.
            this.leave('expired');
          } else if (!isStatus(error, 401)) {
            this.error.set('cancel');
          }
        },
      });
  }

  protected copy(): void {
    void this.document.defaultView?.navigator.clipboard
      .writeText(this.link())
      .then(() => this.copied.set(true))
      .catch(() => this.copied.set(false));
  }

  /** The link field selects its whole text on focus, ready to copy by hand. */
  protected selectAll(event: Event): void {
    (event.target as HTMLInputElement).select();
  }

  /** A view on the match transport: a match against a player in progress is the friend's join. */
  private onView(view: MatchView): void {
    if (view.mode === 'PVP' && view.status === 'IN_PROGRESS') {
      this.clearExpiry();
      // The table shows this view instead of fetching the match again.
      this.gameService.setStartedMatch(view);
      void this.router.navigateByUrl('/match');
    }
  }

  /** A reload while waiting restores the live invite; without one the deck list shows. */
  private restore(): void {
    this.inviteService
      .current()
      .pipe(
        finalize(() => this.restoring.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (invite) => this.waitFor(invite),
        // 404: no live invite. Anything else: the host may still create one.
        error: () => undefined,
      });
  }

  private waitFor(invite: Invite): void {
    this.invite.set(invite);
    this.copied.set(false);
    this.clearExpiry();
    const left = Math.max(0, Date.parse(invite.expiresAt) - Date.now());
    this.expiryTimer = setTimeout(() => this.leave('expired'), left);
  }

  private leave(reason: InviteEnd): void {
    this.clearExpiry();
    void this.router.navigate(['/'], { queryParams: { invite: reason } });
  }

  private clearExpiry(): void {
    if (this.expiryTimer !== null) {
      clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  /**
   * After the server refused the picked deck (deleted or broken meanwhile, e.g. in another tab), a
   * quiet reload of the list: the notice stays, and a failed reload keeps the list as it was.
   */
  private refreshDecks(): void {
    this.deckService
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (decks) => this.decks.set(decks), error: () => undefined });
  }

  private loadDecks(): void {
    this.deckService
      .list()
      .pipe(
        finalize(() => this.loadingDecks.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (decks) => this.decks.set(decks),
        error: (error: unknown) => {
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (!isStatus(error, 401)) {
            this.error.set('loadDecks');
          }
        },
      });
  }
}

function isStatus(error: unknown, status: number): boolean {
  return error instanceof HttpErrorResponse && error.status === status;
}
