import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { MatchView } from './match';

/**
 * The host's invite (InviteController.InviteView): the code to share, when it stops working and
 * the faction and name of the deck the host plays it with.
 */
export type Invite = {
  code: string;
  /** ISO-8601 instant. */
  expiresAt: string;
  factionId: string;
  deckName: string;
};

/** An invite as the joining player sees it (InviteController.InviteDetails). */
export type InviteDetails = {
  hostName: string;
  hostAvatarUrl: string | null;
  hostFactionId: string;
  hostDeckName: string;
  /** ISO-8601 instant. */
  expiresAt: string;
};

/**
 * Invites to a match between two players (`/api/invites`). A 401 on any of them is handled by
 * authInterceptor; the screens map the other error statuses.
 */
@Injectable({ providedIn: 'root' })
export class InviteService {
  private readonly http = inject(HttpClient);

  /**
   * Creates the host's invite with one of their decks, or returns their live one. 404
   * `DECK_NOT_FOUND`: not the host's deck; 409: `DECK_INVALID`, or the host is in a PvP match.
   */
  create(deckId: string): Observable<Invite> {
    return this.http.post<Invite>('/api/invites', { deckId });
  }

  /** The host's live invite; 404 when there is none. */
  current(): Observable<Invite> {
    return this.http.get<Invite>('/api/invites/current');
  }

  /** Who invites; 404 for an unknown, used, cancelled or expired code. */
  details(code: string): Observable<InviteDetails> {
    return this.http.get<InviteDetails>(`/api/invites/${encodeURIComponent(code)}`);
  }

  /**
   * Joins the invite with one of the player's decks and returns the new match's view. 422: the
   * player's own invite; 404: no such live invite, or `DECK_NOT_FOUND`; 409: `DECK_INVALID`, or
   * either player is in a PvP match.
   */
  join(code: string, deckId: string): Observable<MatchView> {
    return this.http.post<MatchView>(`/api/invites/${encodeURIComponent(code)}/join`, {
      deckId,
    });
  }

  /** Cancels the host's invite; 404 when it is no longer live. */
  cancel(code: string): Observable<void> {
    return this.http.delete<void>(`/api/invites/${encodeURIComponent(code)}`);
  }
}
