import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Subscription, finalize, switchMap } from 'rxjs';
import { firstValidDeckOf, isDeckUnavailable } from '../game/deck';
import { DeckService } from '../game/deck.service';
import { GameService } from '../game/game.service';
import { Invite, InviteService } from '../game/invite.service';
import { FactionSummary, MatchView } from '../game/match';
import { MatchTransport } from '../game/match-transport';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { FactionTile } from '../ui/faction-tile/faction-tile';
import { Notice } from '../ui/notice/notice';

type PlayFriendError = 'loadFactions' | 'create' | 'cancel' | 'busy' | 'noDeck';

/** Where the lobby's message about the end of an invite comes from (`/?invite=…`). */
export type InviteEnd = 'expired' | 'cancelled';

/**
 * The host's side of a match against a friend, laid out like the faction select screen: clicking a
 * faction tile creates the invite with the player's first valid deck of that faction (a code and a
 * `/join/<code>` link; until the screen gets its own deck pick), then the
 * screen shows the invite and waits. A reload restores the live invite (GET /api/invites/current).
 * While waiting the screen listens on the match transport: the push of the new match, once the
 * friend joins, opens the table. The invite's expiry or a cancel returns to the lobby with a message.
 */
@Component({
  imports: [FactionTile, LanguageSwitch, Notice, RouterLink],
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
  protected readonly factions = signal<FactionSummary[]>([]);
  /** No answer to the first factions request yet (loading differs from a loaded empty list). */
  protected readonly loadingFactions = signal(true);
  protected readonly invite = signal<Invite | null>(null);
  /**
   * The faction the invite is played with (also after a reload: the restored invite carries it).
   * Its name is looked up in the current factions, so it follows the language; until they load (or
   * if they fail) the id stands in.
   */
  protected readonly inviteFaction = computed(() => {
    const invite = this.invite();
    if (invite === null) {
      return null;
    }
    const faction = this.factions().find((candidate) => candidate.id === invite.factionId);
    return { id: invite.factionId, name: faction?.name ?? invite.factionId };
  });
  /** The host's live invite is being looked up (on entry): nothing to choose yet. */
  protected readonly restoring = signal(true);
  /** The faction whose invite is being created; `null` when no create is in flight. */
  protected readonly creatingFactionId = signal<string | null>(null);
  protected readonly creating = computed(() => this.creatingFactionId() !== null);
  /** A cancel request is in flight. */
  protected readonly working = signal(false);
  protected readonly copied = signal(false);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<PlayFriendError | null>(null);
  protected readonly errorText = computed(() => {
    const t = this.texts().playFriend;
    switch (this.error()) {
      case 'loadFactions':
        return t.loadFactionsFailed;
      case 'create':
        return t.createFailed;
      case 'cancel':
        return t.cancelFailed;
      case 'busy':
        return t.busy;
      case 'noDeck':
        return this.texts().decks.noValidDeck;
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
    // The first run is the entry request; each later run follows a language change.
    effect((onCleanup) => {
      this.languageService.language();
      const request = untracked(() => this.loadFactions());
      onCleanup(() => request.unsubscribe());
    });
    this.destroyRef.onDestroy(() => this.clearExpiry());
  }

  /** A tile click: creates the invite with a deck of that faction straight away. */
  protected create(factionId: string): void {
    if (this.creating()) {
      return;
    }
    this.error.set(null);
    this.creatingFactionId.set(factionId);
    this.deckService
      .list()
      .pipe(
        firstValidDeckOf(factionId),
        switchMap((deckId) => this.inviteService.create(deckId)),
        finalize(() => this.creatingFactionId.set(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (invite) => this.waitFor(invite),
        error: (error: unknown) => {
          if (isDeckUnavailable(error)) {
            this.error.set('noDeck');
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

  /** A reload while waiting restores the live invite; without one the faction tiles show. */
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
        if (!isStatus(error, 401)) {
          // Drop factions from an earlier load so they aren't shown in the old language next to the error.
          this.factions.set([]);
          this.error.set('loadFactions');
        }
      },
    });
  }
}

function isStatus(error: unknown, status: number): boolean {
  return error instanceof HttpErrorResponse && error.status === status;
}
