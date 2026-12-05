import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse, HttpXsrfTokenExtractor } from '@angular/common/http';
import { Injectable, InjectionToken, inject, signal } from '@angular/core';
import {
  Client,
  IMessage,
  ReconnectionTimeMode,
  StompConfig,
  StompHeaders,
  TickerStrategy,
} from '@stomp/stompjs';
import { Observable, Subject, Subscription, defer } from 'rxjs';
import { LanguageService } from '../i18n/language.service';
import { GameService } from './game.service';
import { MatchError, MatchErrorCode, MatchMoveRequest, MatchPush } from './match';
import { MatchConnection, MatchTransport } from './match-transport';
import { newRequestId } from './request-id';

/** The part of the stompjs `Client` the transport uses (a spec replaces it with a fake). */
export type StompClient = Pick<
  Client,
  'activate' | 'deactivate' | 'publish' | 'subscribe' | 'connected'
>;

/** Creates the STOMP client from its configuration; a spec provides a fake one. */
export const STOMP_CLIENT_FACTORY = new InjectionToken<(config: StompConfig) => StompClient>(
  'STOMP_CLIENT_FACTORY',
  { providedIn: 'root', factory: () => (config) => new Client(config) },
);

/** Pushed views (`MatchPush`) for this player, the mover's own carrying its move's `requestId`. */
export const MATCH_QUEUE = '/user/queue/match';
/** Rejected moves (`MatchError`), sent to the mover only. */
export const ERROR_QUEUE = '/user/queue/errors';

/** The first reconnect waits 1 s, each next one twice as long, up to 10 s. */
const RECONNECT_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 10_000;

/**
 * `MatchTransport` over STOMP on a raw WebSocket (`/api/ws`): moves are SENDs to
 * `/app/match.<kind>`, views and errors are pushed to the player's user queues. The socket opens on
 * the first subscription to `views` (the match table) and reconnects with backoff; after every
 * (re)connect the table is resynced, since pushes sent while the socket was down are lost. A resync
 * stays a GET /api/matches/current.
 *
 * A handshake the server refuses (401 once the session has expired) looks to the browser like any
 * other closed socket, and stompjs would retry it forever. So after a connection attempt that
 * closes before CONNECTED, the session is probed with GET /api/me: on 401 the auth interceptor
 * sends the player to sign in and the socket stops retrying; on anything else (server restarting,
 * network down) the retries go on.
 */
@Injectable()
export class StompMatchTransport extends MatchTransport {
  private readonly gameService = inject(GameService);
  private readonly languageService = inject(LanguageService);
  private readonly xsrfTokens = inject(HttpXsrfTokenExtractor);
  private readonly document = inject(DOCUMENT);
  private readonly createClient = inject(STOMP_CLIENT_FACTORY);
  private readonly http = inject(HttpClient);
  private readonly viewSubject = new Subject<MatchPush>();
  private readonly errorSubject = new Subject<MatchError>();
  readonly views: Observable<MatchPush> = defer(() => {
    this.connect();
    return this.viewSubject;
  });
  readonly errors = this.errorSubject.asObservable();
  private readonly connectionState = signal<MatchConnection>('connecting');
  readonly connection = this.connectionState.asReadonly();
  private client: StompClient | null = null;
  /** Moves sent and not answered yet; they fail when the connection drops. */
  private readonly inFlight = new Set<string>();
  /** The GET /current in flight; a newer resync cancels it, so a stale response cannot win. */
  private resyncRequest: Subscription | null = null;
  /** The socket (re)connected while a resync was in flight: resync again once it lands. */
  private resyncAgain = false;
  /** The current connection attempt got CONNECTED; false from `beforeConnect` until then. */
  private stompConnected = false;
  /** The session probe after a failed connection attempt; one at a time. */
  private sessionProbe: Subscription | null = null;

  send(move: MatchMoveRequest): string {
    const requestId = newRequestId();
    const client = this.connect();
    const { kind, ...fields } = move;
    try {
      if (!client.connected) {
        throw new Error('STOMP is not connected');
      }
      client.publish({
        destination: `/app/match.${kind}`,
        body: JSON.stringify({ ...fields, requestId }),
        // The view comes back in the current UI language, as with languageInterceptor over HTTP.
        headers: {
          'content-type': 'application/json',
          'Accept-Language': this.languageService.language(),
        },
      });
      this.inFlight.add(requestId);
    } catch {
      // Reported after the caller has the requestId, so it can match the error to its move.
      queueMicrotask(() => this.fail(requestId));
    }
    return requestId;
  }

  resync(): void {
    this.connect();
    this.resyncAgain = false;
    this.resyncRequest?.unsubscribe();
    this.resyncRequest = this.gameService.currentMatch().subscribe({
      next: (view) => {
        this.viewSubject.next({ requestId: null, view });
        this.repeatResync();
      },
      error: (error: unknown) => {
        this.errorSubject.next(httpError(error));
        this.repeatResync();
      },
    });
  }

  disconnect(): void {
    const client = this.client;
    this.client = null;
    this.resyncAgain = false;
    this.resyncRequest?.unsubscribe();
    this.sessionProbe?.unsubscribe();
    this.sessionProbe = null;
    this.inFlight.clear();
    // The next use opens a new connection: its first CONNECT is not a reconnect.
    this.connectionState.set('connecting');
    void client?.deactivate();
  }

  /** The client, created and activated on first use. */
  private connect(): StompClient {
    if (this.client === null) {
      this.client = this.createClient({
        brokerURL: brokerUrl(this.document.location),
        reconnectDelay: RECONNECT_DELAY_MS,
        maxReconnectDelay: MAX_RECONNECT_DELAY_MS,
        reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
        // The broker closes a session after 30 s without a frame. A worker's timer is not throttled
        // in a background tab the way setInterval is; stompjs falls back to it without workers.
        heartbeatStrategy: TickerStrategy.Worker,
        // Read on every (re)connect: the XSRF-TOKEN cookie is set by the first /api call (authGuard's
        // /api/me) and may change after signing in again.
        beforeConnect: (client) => {
          this.stompConnected = false;
          client.connectHeaders = this.connectHeaders();
        },
        onConnect: () => this.onConnect(),
        onStompError: () => this.failInFlight(),
        onWebSocketClose: () => this.onSocketClosed(),
      });
      this.client.activate();
    }
    return this.client;
  }

  /** The backend checks the raw SPA CSRF token on CONNECT. */
  private connectHeaders(): StompHeaders {
    const token = this.xsrfTokens.getToken();
    return token === null ? {} : { 'X-XSRF-TOKEN': token };
  }

  private onConnect(): void {
    const client = this.client;
    if (client === null) {
      return;
    }
    this.stompConnected = true;
    this.connectionState.set('up');
    // Subscriptions do not survive a reconnect: subscribe on every connect.
    client.subscribe(MATCH_QUEUE, (message) => this.onPush(message));
    client.subscribe(ERROR_QUEUE, (message) => this.onError(message));
    // Pushes sent while the socket was down (or before it first opened) are lost: resync. A resync
    // already in flight (the table's first load) is answered first instead of being cancelled, so
    // the socket never delays the board; it is repeated once it lands.
    if (this.resyncRequest !== null && !this.resyncRequest.closed) {
      this.resyncAgain = true;
    } else {
      this.resync();
    }
  }

  private repeatResync(): void {
    if (this.resyncAgain) {
      this.resync();
    }
  }

  private onPush(message: IMessage): void {
    const push = JSON.parse(message.body) as MatchPush;
    const requestId = push.requestId ?? null;
    if (requestId !== null) {
      this.inFlight.delete(requestId);
    }
    this.viewSubject.next({ requestId, view: push.view });
  }

  private onError(message: IMessage): void {
    const error = JSON.parse(message.body) as Partial<MatchError> & { code?: unknown };
    const requestId = typeof error.requestId === 'string' ? error.requestId : null;
    if (requestId !== null) {
      this.inFlight.delete(requestId);
    }
    this.errorSubject.next({
      requestId,
      code: serverCode(error.code),
      message: typeof error.message === 'string' ? error.message : null,
    });
  }

  private onSocketClosed(): void {
    this.failInFlight();
    if (this.stompConnected) {
      // Only an established connection goes down; a refused attempt leaves the state as it was.
      this.connectionState.set('down');
    } else {
      this.probeSession();
    }
  }

  /**
   * A connection attempt closed before CONNECTED: if the session has expired, stop retrying (the
   * auth interceptor redirects the 401 to sign-in); the next use opens a new socket.
   */
  private probeSession(): void {
    if (this.client === null || (this.sessionProbe !== null && !this.sessionProbe.closed)) {
      return;
    }
    this.sessionProbe = this.http.get('/api/me').subscribe({
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) {
          this.disconnect();
        }
      },
    });
  }

  /** The connection broke: moves still waiting for an answer will never get one. */
  private failInFlight(): void {
    const requestIds = [...this.inFlight];
    this.inFlight.clear();
    for (const requestId of requestIds) {
      this.fail(requestId);
    }
  }

  private fail(requestId: string): void {
    this.errorSubject.next({ requestId, code: 'FAILED', message: null });
  }
}

/** `wss://host/api/ws` on https, `ws://host/api/ws` on http. */
export function brokerUrl(location: Location): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}/api/ws`;
}

/** A code the server sent (`STALE`/`REJECTED`/`NOT_FOUND`); anything else counts as failed. */
function serverCode(code: unknown): MatchErrorCode {
  return code === 'STALE' || code === 'REJECTED' || code === 'NOT_FOUND' ? code : 'FAILED';
}

/** Maps a failed resync (GET /current) to a transport error without a `requestId`. */
function httpError(error: unknown): MatchError {
  if (!(error instanceof HttpErrorResponse)) {
    return { requestId: null, code: 'FAILED', message: null };
  }
  const body: unknown = error.error;
  const message =
    typeof body === 'object' &&
    body !== null &&
    'message' in body &&
    typeof body.message === 'string'
      ? body.message
      : null;
  return { requestId: null, code: httpCode(error.status), message };
}

function httpCode(status: number): MatchErrorCode {
  switch (status) {
    case 404:
      return 'NOT_FOUND';
    case 401:
      return 'UNAUTHORIZED';
    default:
      return 'FAILED';
  }
}
