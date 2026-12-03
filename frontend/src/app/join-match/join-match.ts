import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, finalize } from 'rxjs';
import { GameService } from '../game/game.service';
import { InviteDetails, InviteService } from '../game/invite.service';
import { FactionSummary } from '../game/match';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { BrandMark } from '../ui/brand-mark/brand-mark';
import { FactionPicker } from '../ui/faction-picker/faction-picker';

type JoinMatchError = 'loadFactions' | 'notFound' | 'ownCode' | 'busy' | 'join';

/**
 * The joining player's side of a match against a friend (`/join/:code`): who invites and with which
 * faction, the player's own faction choice, and Join, which starts the match and opens the table.
 * An unknown or expired code shows a message instead of the choice.
 */
@Component({
  imports: [BrandMark, FactionPicker, LanguageSwitch, RouterLink],
  selector: 'app-join-match',
  styleUrl: './join-match.css',
  templateUrl: './join-match.html',
})
export class JoinMatch {
  private readonly gameService = inject(GameService);
  private readonly inviteService = inject(InviteService);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);

  private readonly paramMap = toSignal(inject(ActivatedRoute).paramMap);
  /** The invite code from the route (`join/:code`). */
  protected readonly code = computed(() => this.paramMap()?.get('code') ?? '');

  protected readonly texts = this.languageService.texts;
  protected readonly factions = signal<FactionSummary[]>([]);
  protected readonly selectedFactionId = signal<string | null>(null);
  protected readonly invite = signal<InviteDetails | null>(null);
  protected readonly joining = signal(false);
  /** A key, not text — the message is taken from the dictionary at render time. */
  protected readonly error = signal<JoinMatchError | null>(null);
  protected readonly errorText = computed(() => {
    const t = this.texts().joinMatch;
    switch (this.error()) {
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
      default:
        return null;
    }
  });
  /** The host's faction name, from the faction list in the UI language (its id until it loads). */
  protected readonly hostFaction = computed(() => {
    const invite = this.invite();
    if (invite === null) {
      return null;
    }
    const faction = this.factions().find((candidate) => candidate.id === invite.hostFactionId);
    return faction?.name ?? invite.hostFactionId;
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

  protected select(factionId: string): void {
    this.selectedFactionId.set(factionId);
  }

  protected join(): void {
    const factionId = this.selectedFactionId();
    if (factionId === null) {
      return;
    }
    this.error.set(null);
    this.joining.set(true);
    this.inviteService
      .join(this.code(), factionId)
      .pipe(finalize(() => this.joining.set(false)))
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
    return this.inviteService.details(code).subscribe({
      next: (invite) => this.invite.set(invite),
      error: (error: unknown) => {
        if (!isStatus(error, 401)) {
          this.invite.set(null);
          this.error.set('notFound');
        }
      },
    });
  }

  private loadFactions(): Subscription {
    return this.gameService.factions().subscribe({
      next: (factions) => {
        this.factions.set(factions);
        if (this.error() === 'loadFactions') {
          this.error.set(null);
        }
      },
      error: (error: unknown) => {
        if (!isStatus(error, 401) && this.error() !== 'notFound') {
          this.factions.set([]);
          this.error.set('loadFactions');
        }
      },
    });
  }
}

/** A failed join: 400 is the player's own code, 404 a code no longer live, 409 a PvP match. */
function joinError(error: unknown): JoinMatchError | null {
  if (!(error instanceof HttpErrorResponse)) {
    return 'join';
  }
  switch (error.status) {
    case 400:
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
