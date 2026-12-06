import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { DeckChanges, DeckDetails, DeckPool, DeckSummary, NewDeck } from './deck';

/**
 * The player's own decks (`/api/decks`). A 401 on any of them is handled by authInterceptor; the
 * screens map the other statuses and the `DeckError` codes. A foreign or unknown id answers 404.
 */
@Injectable({ providedIn: 'root' })
export class DeckService {
  private readonly http = inject(HttpClient);

  /** The player's decks, most recently changed first; the first call seeds the starter decks. */
  list(): Observable<DeckSummary[]> {
    return this.http.get<DeckSummary[]>('/api/decks');
  }

  /** One deck with its cards and, for a deck that breaks the rules, its problems. */
  get(id: string): Observable<DeckDetails> {
    return this.http.get<DeckDetails>(`/api/decks/${encodeURIComponent(id)}`);
  }

  /** The cards a deck of the faction may hold. 400: unknown or unplayable faction. */
  pool(factionId: string): Observable<DeckPool> {
    return this.http.get<DeckPool>('/api/decks/pool', { params: { factionId } });
  }

  /** 400: the deck or its name breaks the rules; 409: `DECK_NAME_TAKEN` or `DECK_LIMIT`. */
  create(deck: NewDeck): Observable<DeckDetails> {
    return this.http.post<DeckDetails>('/api/decks', deck);
  }

  /** 400: the deck or its name breaks the rules; 404: no such deck; 409: `DECK_NAME_TAKEN`. */
  update(id: string, changes: DeckChanges): Observable<DeckDetails> {
    return this.http.put<DeckDetails>(`/api/decks/${encodeURIComponent(id)}`, changes);
  }

  /** 404: no such deck; 409 `LAST_DECK`: the player's only deck. */
  delete(id: string): Observable<void> {
    return this.http.delete<void>(`/api/decks/${encodeURIComponent(id)}`);
  }
}
