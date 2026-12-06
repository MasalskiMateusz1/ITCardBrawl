import { Signal } from '@angular/core';
import { Observable } from 'rxjs';
import { MatchError, MatchMoveRequest, MatchPush } from './match';

/**
 * The match connection: `connecting` until the first CONNECT succeeds (a refused attempt stays
 * here, and so does a closed connection after `disconnect`), `up` while connected, `down` once an
 * established connection has closed, until the next CONNECT succeeds. So `down` means "it worked
 * and is lost", and `down` → `up` is a reconnect.
 */
export type MatchConnection = 'connecting' | 'up' | 'down';

/**
 * How the match table talks to the backend: one stream of views, one stream of errors and one way
 * to send moves, whatever carries them (STOMP over a WebSocket, `StompMatchTransport`). Provided
 * app-wide in `app.config.ts`.
 */
export abstract class MatchTransport {
  /**
   * Every view for the table: answers to moves (with their `requestId`), resyncs and pushes nobody
   * asked for (`null`).
   */
  abstract readonly views: Observable<MatchPush>;
  /** Failed moves (with their `requestId`) and failed resyncs (`null`). */
  abstract readonly errors: Observable<MatchError>;
  /** The state of the connection (see `MatchConnection`). */
  abstract readonly connection: Signal<MatchConnection>;

  /** Sends a move and returns its `requestId`; its view or error arrives on the streams. */
  abstract send(move: MatchMoveRequest): string;

  /**
   * Fetches the current match (GET /api/matches/current) and emits it on `views` with
   * `requestId: null`. A newer resync supersedes one still in flight.
   */
  abstract resync(): void;

  /** Closes the connection (on sign-out); the next use opens a new one. */
  abstract disconnect(): void;
}
