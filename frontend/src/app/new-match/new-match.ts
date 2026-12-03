import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subscription, finalize } from 'rxjs';
import { GameService } from '../game/game.service';
import { RULES } from '../game/rules';
import { LanguageSwitch } from '../i18n/language-switch';
import { CardFaceView, CardType, FactionSummary } from '../game/match';
import { LanguageService } from '../i18n/language.service';
import { Messages } from '../i18n/messages';
import { Card } from '../ui/card/card';
import { Notice } from '../ui/notice/notice';

type NewMatchError = 'loadFactions' | 'startMatch';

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

/** A faction tile: the faction plus its showcase split into the full card and the compact ones. */
type FactionTile = {
  faction: FactionSummary;
  full: ShowcaseCard | null;
  compact: ShowcaseCard[];
};

/**
 * The faction select screen (FactionSelect.dc.html): each faction is a tile that starts a match
 * against the computer as that faction on one click.
 */
@Component({
  imports: [RouterLink, Card, LanguageSwitch, Notice],
  selector: 'app-new-match',
  styleUrl: './new-match.css',
  templateUrl: './new-match.html',
})
export class NewMatch {
  private readonly gameService = inject(GameService);
  private readonly router = inject(Router);
  private readonly languageService = inject(LanguageService);

  protected readonly texts = this.languageService.texts;
  protected readonly rules = RULES;
  protected readonly factions = signal<FactionSummary[]>([]);
  protected readonly tiles = computed<FactionTile[]>(() => {
    const texts = this.texts();
    return this.factions().map((faction) => {
      const [full, ...compact] = faction.showcase.map((card) => showcaseCard(card, texts));
      return { faction, full: full ?? null, compact };
    });
  });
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
        if (this.error() === 'loadFactions') {
          this.error.set(null);
        }
      },
      error: (error: unknown) => {
        // A 401 is handled by authInterceptor, which redirects to /sign-in.
        if (!(error instanceof HttpErrorResponse && error.status === 401)) {
          // Drop factions from an earlier load so they aren't shown in the old language next to the error.
          this.factions.set([]);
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
    this.gameService
      .startMatch(factionId)
      .pipe(finalize(() => this.startingFactionId.set(null)))
      .subscribe({
        next: (match) => {
          // The table takes this response instead of its first GET /current.
          this.gameService.setStartedMatch(match);
          void this.router.navigateByUrl('/match');
        },
        error: (error: unknown) => {
          // A 401 is handled by authInterceptor, which redirects to /sign-in.
          if (!(error instanceof HttpErrorResponse && error.status === 401)) {
            this.error.set('startMatch');
          }
        },
      });
  }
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
