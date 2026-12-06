import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { FactionSummary, MatchView, RulesView } from './match';

/** Game API calls. A 401 on any of them is handled by authInterceptor. */
@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly http = inject(HttpClient);
  /** The start response, handed from new-match to the table once; not kept on the server. */
  private startedMatch: MatchView | null = null;

  /** Stores the start response so the table can play back the computer's first turn. */
  setStartedMatch(match: MatchView): void {
    this.startedMatch = match;
  }

  /** Returns the stored start response once, then forgets it. */
  takeStartedMatch(): MatchView | null {
    const match = this.startedMatch;
    this.startedMatch = null;
    return match;
  }

  factions(): Observable<FactionSummary[]> {
    return this.http.get<FactionSummary[]>('/api/factions');
  }

  rules(): Observable<RulesView> {
    return this.http.get<RulesView>('/api/rules');
  }

  /** 404 `DECK_NOT_FOUND`: not the player's deck; 409 `DECK_INVALID` or a match with a friend. */
  startMatch(deckId: string): Observable<MatchView> {
    return this.http.post<MatchView>('/api/matches', { deckId });
  }

  /** Starts the guided tutorial; replaces a computer match, 409 while in a match with a friend. */
  startTutorial(): Observable<MatchView> {
    return this.http.post<MatchView>('/api/matches/tutorial', null);
  }

  rematch(id: string, deckId: string, accept: boolean): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/matches/${id}/rematch${accept ? '/accept' : ''}`, {
      deckId,
    });
  }

  cancelRematch(id: string, leaving = false): Observable<void> {
    return this.http.delete<void>(`/api/matches/${id}/rematch`, {
      params: leaving ? { leaving: true } : {},
    });
  }

  hasActiveMatch(): Observable<boolean> {
    return this.http.get<boolean>('/api/matches/current/active');
  }

  /** The table's resync; moves travel over the match transport (STOMP), not through this service. */
  currentMatch(): Observable<MatchView> {
    return this.http.get<MatchView>('/api/matches/current');
  }
}
