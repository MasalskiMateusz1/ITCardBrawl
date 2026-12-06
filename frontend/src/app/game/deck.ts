import { HttpErrorResponse } from '@angular/common/http';
import { CardFaceView } from './match';

/**
 * Mirror of the deck API (`/api/decks`, DeckController and DeckErrorView). The rules themselves
 * live in Java (DeckRules); the SPA only counts cards for the editor and shows the server's verdict.
 */

/** `DeckService.MAX_NAME_LENGTH`: the longest deck name the server accepts (after trimming). */
export const DECK_NAME_MAX_LENGTH = 40;

/** A deck in the player's list (GET /api/decks); `valid: false` when the catalog changed under it. */
export type DeckSummary = {
  id: string;
  name: string;
  factionId: string;
  cardCount: number;
  valid: boolean;
};

/**
 * A match start refused for the picked deck: the server's 404 `DECK_NOT_FOUND` / 409
 * `DECK_INVALID` (the deck went away or broke after the list was read).
 */
export function isDeckUnavailable(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse)) {
    return false;
  }
  const code = (error.error as Partial<DeckError> | null)?.code;
  return code === 'DECK_NOT_FOUND' || code === 'DECK_INVALID';
}

/** One card of a deck and how many copies of it the deck holds. */
export type DeckCardEntry = {
  cardId: string;
  copies: number;
};

/** Why a deck breaks the rules (DeckProblem); `cardId` is set where a card is at fault. */
export type DeckProblemCode =
  'UNKNOWN_FACTION' | 'UNKNOWN_CARD' | 'FOREIGN_CARD' | 'COPIES_OUT_OF_RANGE' | 'WRONG_SIZE';

export type DeckProblem = {
  code: DeckProblemCode;
  cardId?: string | null;
};

/** A whole deck (GET/POST/PUT /api/decks/{id}); `problems` is empty for a valid deck. */
export type DeckDetails = {
  id: string;
  name: string;
  factionId: string;
  cards: DeckCardEntry[];
  valid: boolean;
  problems: DeckProblem[];
};

/** The cards a deck of a faction may hold (GET /api/decks/pool), localized like `/api/factions`. */
export type DeckPool = {
  factionId: string;
  maxCopies: number;
  deckSize: number;
  cards: CardFaceView[];
};

/** POST /api/decks. */
export type NewDeck = {
  name: string;
  factionId: string;
  cards: DeckCardEntry[];
};

/** PUT /api/decks/{id}: the faction of a deck never changes. */
export type DeckChanges = {
  name: string;
  cards: DeckCardEntry[];
};

/**
 * The body of a deck error (DeckErrorView). `code` is stable and mapped to i18n by the screens
 * (e.g. `DECK_NAME_TAKEN`, `DECK_LIMIT`, `LAST_DECK`); `message` is the server's Polish runtime
 * text and never shown; `problems` comes with a 400 for a deck that breaks the rules.
 */
export type DeckError = {
  code: string;
  message?: string;
  problems?: DeckProblem[] | null;
};
