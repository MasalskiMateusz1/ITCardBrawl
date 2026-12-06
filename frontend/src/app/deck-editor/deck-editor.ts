import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, finalize } from 'rxjs';
import {
  DECK_NAME_MAX_LENGTH,
  DeckCardEntry,
  DeckDetails,
  DeckError,
  DeckPool,
  DeckProblem,
} from '../game/deck';
import { DeckService } from '../game/deck.service';
import { CardFaceView, CardType } from '../game/match';
import { RULES } from '../game/rules';
import { LanguageSwitch } from '../i18n/language-switch';
import { LanguageService } from '../i18n/language.service';
import { Messages } from '../i18n/messages';
import { Card } from '../ui/card/card';
import { Notice } from '../ui/notice/notice';

/**
 * Where the editor stands: loading the deck and the pool, ready to edit, or stopped by a 404 deck,
 * an unknown faction (a new deck without a usable `?faction=`) or any other load failure.
 */
type EditorState = 'loading' | 'ready' | 'notFound' | 'unknownFaction' | 'failed';

/** Why a save failed (keys and server problems, not text: the texts follow the language). */
type SaveError =
  | { kind: 'nameTaken' | 'deckLimit' | 'notFound' | 'nameInvalid' | 'failed' }
  | { kind: 'problems'; problems: DeckProblem[] };

/** A pool card as `app-card` renders it, plus its copies in the deck and whether one more fits. */
type PoolCard = {
  cardId: string;
  faction: string;
  type: CardType;
  name: string;
  cost: number;
  attack: number | null;
  health: number | null;
  keyword: string | null;
  duration: number | null;
  copies: number;
  canAdd: boolean;
};

/** A deck entry: one row per card with its copies; `known: false` for a card not in the pool. */
type DeckRow = {
  cardId: string;
  name: string;
  cost: number | null;
  faction: string;
  copies: number;
  known: boolean;
};

/**
 * The deck editor (`/decks/new?faction=`, `/decks/:id`): the faction's pool on the left (click adds
 * a copy), the deck on the right (click removes one), a live counter and Save. The rules are the
 * server's: the editor only stops at the copy limit and the deck size the pool response names, and
 * shows the server's verdict mapped to the dictionary.
 */
@Component({
  imports: [Card, LanguageSwitch, Notice, RouterLink],
  selector: 'app-deck-editor',
  styleUrl: './deck-editor.css',
  templateUrl: './deck-editor.html',
})
export class DeckEditor {
  private readonly deckService = inject(DeckService);
  private readonly languageService = inject(LanguageService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly texts = this.languageService.texts;
  protected readonly nameMaxLength = DECK_NAME_MAX_LENGTH;

  /** The edited deck's id; `null` for a new deck. */
  protected readonly deckId: string | null = this.route.snapshot.paramMap.get('id');
  protected readonly factionId = signal<string | null>(null);
  protected readonly name = signal('');
  /** The deck's cards in the order they were added (the view sorts them by the pool). */
  protected readonly entries = signal<DeckCardEntry[]>([]);
  protected readonly pool = signal<DeckPool | null>(null);
  protected readonly state = signal<EditorState>('loading');
  /** The problems the server reported for the opened deck (an invalid deck); empty otherwise. */
  protected readonly loadedProblems = signal<DeckProblem[]>([]);
  protected readonly saving = signal(false);
  protected readonly saveError = signal<SaveError | null>(null);

  protected readonly deckSize = computed(() => this.pool()?.deckSize ?? RULES.deckSize);
  protected readonly total = computed(() =>
    this.entries().reduce((sum, entry) => sum + entry.copies, 0),
  );
  protected readonly full = computed(() => this.total() >= this.deckSize());
  protected readonly canSave = computed(
    () =>
      this.state() === 'ready' &&
      !this.saving() &&
      this.total() === this.deckSize() &&
      this.name().trim().length > 0,
  );

  protected readonly factionName = computed(() => {
    const id = this.factionId();
    return id === null ? '' : (this.texts().card.faction[id] ?? id);
  });

  private readonly copiesById = computed(
    () => new Map(this.entries().map((entry) => [entry.cardId, entry.copies])),
  );

  protected readonly poolCards = computed<PoolCard[]>(() => {
    const pool = this.pool();
    if (pool === null) {
      return [];
    }
    const texts = this.texts();
    const copies = this.copiesById();
    const full = this.full();
    return pool.cards.map((card) => {
      const count = copies.get(card.cardId) ?? 0;
      return {
        ...cardProps(card, texts),
        copies: count,
        canAdd: !full && count < pool.maxCopies,
      };
    });
  });

  /** The deck grouped by card, in pool order; cards the pool lacks (unknown, foreign) come last. */
  protected readonly deckRows = computed<DeckRow[]>(() => {
    const cards = this.pool()?.cards ?? [];
    const index = new Map(cards.map((card, position) => [card.cardId, position]));
    const texts = this.texts();
    return this.entries()
      .map((entry): DeckRow => {
        const position = index.get(entry.cardId);
        const card = position === undefined ? undefined : cards[position];
        return {
          cardId: entry.cardId,
          name: card?.name ?? texts.deckEditor.unknownCard(entry.cardId),
          cost: card?.cost ?? null,
          faction: card?.faction ?? 'neutral',
          copies: entry.copies,
          known: card !== undefined,
        };
      })
      .sort(
        (a, b) =>
          (index.get(a.cardId) ?? Number.MAX_SAFE_INTEGER) -
          (index.get(b.cardId) ?? Number.MAX_SAFE_INTEGER),
      );
  });

  /** The opened deck's problems as dictionary lines. */
  protected readonly loadedProblemTexts = computed(() =>
    this.loadedProblems().map((problem) => this.problemText(problem)),
  );

  protected readonly saveErrorTexts = computed<string[]>(() => {
    const error = this.saveError();
    const t = this.texts().deckEditor;
    switch (error?.kind) {
      case undefined:
        return [];
      case 'nameTaken':
        return [t.nameTaken];
      case 'deckLimit':
        return [t.deckLimit];
      case 'notFound':
        return [t.notFound];
      case 'nameInvalid':
        return [t.nameInvalid(DECK_NAME_MAX_LENGTH)];
      case 'problems':
        return [...new Set(error.problems.map((problem) => this.problemText(problem)))];
      default:
        return [t.saveFailed];
    }
  });

  constructor() {
    if (this.deckId === null) {
      const faction = this.route.snapshot.queryParamMap.get('faction');
      if (faction) {
        this.factionId.set(faction);
      } else {
        this.state.set('unknownFaction');
      }
    } else {
      this.loadDeck(this.deckId);
    }
    // The pool is localized: load it once the faction is known and again after each language
    // change. Cleanup cancels a stale request.
    effect((onCleanup) => {
      const factionId = this.factionId();
      this.languageService.language();
      if (factionId === null) {
        return;
      }
      const request = untracked(() => this.loadPool(factionId));
      onCleanup(() => request.unsubscribe());
    });
  }

  private loadDeck(id: string): void {
    this.deckService.get(id).subscribe({
      next: (deck) => {
        this.name.set(deck.name);
        this.entries.set(deck.cards.filter((entry) => entry.copies > 0));
        this.loadedProblems.set(deck.valid ? [] : deck.problems);
        this.factionId.set(deck.factionId);
      },
      error: (error: unknown) => {
        // A 401 is handled by authInterceptor, which redirects to /sign-in.
        if (status(error) !== 401) {
          this.state.set(status(error) === 404 ? 'notFound' : 'failed');
        }
      },
    });
  }

  private loadPool(factionId: string) {
    return this.deckService.pool(factionId).subscribe({
      next: (pool) => {
        this.pool.set(pool);
        this.state.set('ready');
      },
      error: (error: unknown) => {
        if (status(error) !== 401) {
          this.pool.set(null);
          this.state.set(status(error) === 400 ? 'unknownFaction' : 'failed');
        }
      },
    });
  }

  protected onNameInput(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
    this.saveError.set(null);
  }

  /** A pool card click: one more copy, unless the card is at its limit or the deck is full. */
  protected add(cardId: string): void {
    const pool = this.pool();
    const copies = this.copiesById().get(cardId) ?? 0;
    if (pool === null || this.full() || copies >= pool.maxCopies) {
      return;
    }
    this.saveError.set(null);
    this.entries.update((entries) =>
      copies === 0
        ? [...entries, { cardId, copies: 1 }]
        : entries.map((entry) =>
            entry.cardId === cardId ? { ...entry, copies: entry.copies + 1 } : entry,
          ),
    );
  }

  /** A deck entry click: one copy less; the entry leaves the deck with its last copy. */
  protected remove(cardId: string): void {
    this.saveError.set(null);
    this.entries.update((entries) =>
      entries
        .map((entry) => (entry.cardId === cardId ? { ...entry, copies: entry.copies - 1 } : entry))
        .filter((entry) => entry.copies > 0),
    );
  }

  protected save(): void {
    const factionId = this.factionId();
    if (!this.canSave() || factionId === null) {
      return;
    }
    const name = this.name().trim();
    const cards = this.entries();
    const request: Observable<DeckDetails> =
      this.deckId === null
        ? this.deckService.create({ name, factionId, cards })
        : this.deckService.update(this.deckId, { name, cards });
    this.saveError.set(null);
    this.saving.set(true);
    request.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: () => void this.router.navigateByUrl('/decks'),
      error: (error: unknown) => {
        if (status(error) !== 401) {
          this.saveError.set(saveError(error));
        }
      },
    });
  }

  private problemText(problem: DeckProblem): string {
    const t = this.texts().deckEditor.problem;
    const pool = this.pool();
    const card =
      pool?.cards.find((candidate) => candidate.cardId === problem.cardId)?.name ??
      problem.cardId ??
      '';
    switch (problem.code) {
      case 'UNKNOWN_FACTION':
        return t.UNKNOWN_FACTION;
      case 'UNKNOWN_CARD':
        return t.UNKNOWN_CARD(card);
      case 'FOREIGN_CARD':
        return t.FOREIGN_CARD(card);
      case 'COPIES_OUT_OF_RANGE':
        return t.COPIES_OUT_OF_RANGE(card, pool?.maxCopies ?? 2);
      case 'WRONG_SIZE':
        return t.WRONG_SIZE(this.deckSize());
    }
  }
}

function status(error: unknown): number | null {
  return error instanceof HttpErrorResponse ? error.status : null;
}

/** Maps a failed save to its key by the stable `code` (and `problems`) of the DeckErrorView. */
function saveError(error: unknown): SaveError {
  const body = error instanceof HttpErrorResponse ? (error.error as DeckError | null) : null;
  switch (status(error)) {
    case 409:
      if (body?.code === 'DECK_NAME_TAKEN') {
        return { kind: 'nameTaken' };
      }
      return body?.code === 'DECK_LIMIT' ? { kind: 'deckLimit' } : { kind: 'failed' };
    case 404:
      return { kind: 'notFound' };
    case 400:
      return body?.problems?.length
        ? { kind: 'problems', problems: body.problems }
        : { kind: 'nameInvalid' };
    default:
      return { kind: 'failed' };
  }
}

/** The `app-card` inputs of a pool card, localized like a hand card's keyword line. */
function cardProps(card: CardFaceView, texts: Messages) {
  return {
    cardId: card.cardId,
    faction: card.faction,
    type: card.type,
    name: card.name,
    cost: card.cost,
    attack: card.attack,
    health: card.health,
    keyword: card.ability ? texts.matchTable.keyword[card.ability.keyword] : null,
    duration: card.duration,
  };
}
