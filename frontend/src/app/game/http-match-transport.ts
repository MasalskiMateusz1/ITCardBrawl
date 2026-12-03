import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, Subject, Subscription } from 'rxjs';
import { GameService } from './game.service';
import { MatchError, MatchErrorCode, MatchMoveRequest, MatchPush, MatchView } from './match';
import { MatchTransport } from './match-transport';

/** `MatchTransport` over the REST API: one POST per move, GET /current for a resync. */
@Injectable()
export class HttpMatchTransport extends MatchTransport {
  private readonly gameService = inject(GameService);
  private readonly viewSubject = new Subject<MatchPush>();
  private readonly errorSubject = new Subject<MatchError>();
  readonly views = this.viewSubject.asObservable();
  readonly errors = this.errorSubject.asObservable();
  private nextRequest = 0;
  /** The GET /current in flight; a newer resync cancels it, so a stale response cannot win. */
  private resyncRequest: Subscription | null = null;

  send(move: MatchMoveRequest): string {
    const requestId = `http-${++this.nextRequest}`;
    this.request(move).subscribe({
      next: (view) => this.viewSubject.next({ requestId, view }),
      error: (error: unknown) => this.errorSubject.next(matchError(requestId, error)),
    });
    return requestId;
  }

  resync(): void {
    this.resyncRequest?.unsubscribe();
    this.resyncRequest = this.gameService.currentMatch().subscribe({
      next: (view) => this.viewSubject.next({ requestId: null, view }),
      error: (error: unknown) => this.errorSubject.next(matchError(null, error)),
    });
  }

  private request(move: MatchMoveRequest): Observable<MatchView> {
    switch (move.kind) {
      case 'play':
        return this.gameService.playCard(move.matchId, move.turn, move.instanceId, move.target);
      case 'attack':
        return this.gameService.attack(move.matchId, move.turn, move.attackerId, move.targetId);
      case 'end-turn':
        return this.gameService.endTurn(move.matchId, move.turn);
    }
  }
}

/** Maps an HTTP failure to a transport error (409/400/404/401; anything else has failed). */
function matchError(requestId: string | null, error: unknown): MatchError {
  if (!(error instanceof HttpErrorResponse)) {
    return { requestId, code: 'FAILED', message: null };
  }
  const body: unknown = error.error;
  const message =
    typeof body === 'object' &&
    body !== null &&
    'message' in body &&
    typeof body.message === 'string'
      ? body.message
      : null;
  return { requestId, code: errorCode(error.status), message };
}

function errorCode(status: number): MatchErrorCode {
  switch (status) {
    case 409:
      return 'STALE';
    case 400:
      return 'REJECTED';
    case 404:
      return 'NOT_FOUND';
    case 401:
      return 'UNAUTHORIZED';
    default:
      return 'FAILED';
  }
}
