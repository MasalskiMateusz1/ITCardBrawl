import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type {
  Client,
  IFrame,
  IMessage,
  IPublishParams,
  StompConfig,
  StompHeaders,
  StompSubscription,
} from '@stomp/stompjs';
import { Subscription } from 'rxjs';
import { LanguageService } from '../i18n/language.service';
import { MatchError, MatchPush, MatchView } from './match';
import {
  ERROR_QUEUE,
  MATCH_QUEUE,
  STOMP_CLIENT_FACTORY,
  StompMatchTransport,
  brokerUrl,
} from './stomp-match-transport';

const MATCH_ID = '00000000-0000-0000-0000-000000000001';

/** Only the identity matters here: the transport passes the view through untouched. */
const VIEW = { matchId: MATCH_ID, turn: { number: 3 } } as MatchView;
const OTHER_VIEW = { matchId: MATCH_ID, turn: { number: 4 } } as MatchView;

/**
 * Stands in for the stompjs `Client`: records what the transport does with it and lets a spec play
 * the broker's part (accept the CONNECT, deliver frames, drop the socket).
 */
class FakeStompClient {
  connected = false;
  activations = 0;
  deactivations = 0;
  connectHeaders: StompHeaders = {};
  readonly published: IPublishParams[] = [];
  /** The latest subscription per destination (a reconnect subscribes again). */
  readonly subscriptions = new Map<string, (message: IMessage) => void>();
  subscribeCalls = 0;

  constructor(readonly config: StompConfig) {}

  activate(): void {
    this.activations++;
  }

  deactivate(): Promise<void> {
    this.deactivations++;
    this.connected = false;
    return Promise.resolve();
  }

  publish(params: IPublishParams): void {
    this.published.push(params);
  }

  subscribe(destination: string, callback: (message: IMessage) => void): StompSubscription {
    this.subscribeCalls++;
    this.subscriptions.set(destination, callback);
    return { id: destination, unsubscribe: () => undefined };
  }

  /** The broker accepts a CONNECT: `beforeConnect` sets its headers, then `onConnect` runs. */
  async acceptConnect(): Promise<void> {
    await this.config.beforeConnect?.(this as unknown as Client);
    this.connected = true;
    this.config.onConnect?.({} as IFrame);
  }

  /**
   * A connection attempt whose socket closes before CONNECTED (e.g. the handshake answered 401);
   * stompjs would retry after a delay.
   */
  async refuseConnect(): Promise<void> {
    await this.config.beforeConnect?.(this as unknown as Client);
    this.connected = false;
    this.config.onWebSocketClose?.({} as CloseEvent);
  }

  /** The socket closes (network, proxy restart); stompjs would reconnect after a delay. */
  dropSocket(): void {
    this.connected = false;
    this.config.onWebSocketClose?.({} as CloseEvent);
  }

  /** The broker answers with an ERROR frame (and closes the connection). */
  stompError(): void {
    this.config.onStompError?.({} as IFrame);
  }

  deliver(destination: string, body: unknown): void {
    const callback = this.subscriptions.get(destination);
    if (callback === undefined) {
      throw new Error(`No subscription to ${destination}`);
    }
    callback({ body: JSON.stringify(body) } as IMessage);
  }
}

describe('StompMatchTransport', () => {
  let httpTesting: HttpTestingController;
  let transport: StompMatchTransport;
  let clients: FakeStompClient[];
  let views: MatchPush[];
  let errors: MatchError[];
  let subscriptions: Subscription;

  beforeEach(() => {
    clients = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        StompMatchTransport,
        {
          provide: STOMP_CLIENT_FACTORY,
          useValue: (config: StompConfig) => {
            const client = new FakeStompClient(config);
            clients.push(client);
            return client;
          },
        },
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    transport = TestBed.inject(StompMatchTransport);
    views = [];
    errors = [];
    subscriptions = new Subscription();
  });

  afterEach(() => {
    subscriptions.unsubscribe();
    httpTesting.verify();
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    localStorage.clear();
  });

  /** Subscribes like the match table does (which opens the socket). */
  function open(): FakeStompClient {
    subscriptions.add(transport.views.subscribe((push) => views.push(push)));
    subscriptions.add(transport.errors.subscribe((error) => errors.push(error)));
    return clients[clients.length - 1];
  }

  /** Opens the socket, accepts the CONNECT and answers the resync that follows it. */
  async function connected(): Promise<FakeStompClient> {
    const client = open();
    await client.acceptConnect();
    httpTesting.expectOne({ method: 'GET', url: '/api/matches/current' }).flush(VIEW);
    views = [];
    return client;
  }

  it('opens the socket on the first subscription to views, once', () => {
    expect(clients).toEqual([]);

    const client = open();
    subscriptions.add(transport.views.subscribe());

    expect(clients).toHaveLength(1);
    expect(client.activations).toBe(1);
    expect(client.config.brokerURL).toBe(brokerUrl(document.location));
    expect(client.config.brokerURL).toMatch(/^ws:\/\/.+\/api\/ws$/);
  });

  it('derives the broker URL from the page location', () => {
    expect(brokerUrl({ protocol: 'https:', host: 'cards.example.com' } as Location)).toBe(
      'wss://cards.example.com/api/ws',
    );
    expect(brokerUrl({ protocol: 'http:', host: 'localhost:4200' } as Location)).toBe(
      'ws://localhost:4200/api/ws',
    );
  });

  it('reconnects with a backoff from 1 s up to 10 s', () => {
    const { config } = open();

    expect(config.reconnectDelay).toBe(1_000);
    expect(config.maxReconnectDelay).toBe(10_000);
  });

  it('sends the XSRF-TOKEN cookie as the X-XSRF-TOKEN header on every CONNECT', async () => {
    document.cookie = 'XSRF-TOKEN=token-1; path=/';
    const client = open();

    await client.acceptConnect();
    httpTesting.expectOne('/api/matches/current').flush(VIEW);
    expect(client.connectHeaders).toEqual({ 'X-XSRF-TOKEN': 'token-1' });

    // A reconnect reads the cookie again (it changes after signing in again).
    document.cookie = 'XSRF-TOKEN=token-2; path=/';
    client.dropSocket();
    await client.acceptConnect();
    httpTesting.expectOne('/api/matches/current').flush(VIEW);
    expect(client.connectHeaders).toEqual({ 'X-XSRF-TOKEN': 'token-2' });
  });

  it('sends no CSRF header while there is no XSRF-TOKEN cookie yet', async () => {
    const client = open();

    await client.acceptConnect();
    httpTesting.expectOne('/api/matches/current').flush(VIEW);

    expect(client.connectHeaders).toEqual({});
  });

  it('subscribes to its queues and resyncs after the connect and after every reconnect', async () => {
    const client = open();

    await client.acceptConnect();
    expect([...client.subscriptions.keys()]).toEqual([MATCH_QUEUE, ERROR_QUEUE]);
    httpTesting.expectOne({ method: 'GET', url: '/api/matches/current' }).flush(VIEW);
    expect(views).toEqual([{ requestId: null, view: VIEW }]);

    client.dropSocket();
    await client.acceptConnect();

    expect(client.subscribeCalls).toBe(4);
    httpTesting.expectOne({ method: 'GET', url: '/api/matches/current' }).flush(OTHER_VIEW);
    expect(views).toEqual([
      { requestId: null, view: VIEW },
      { requestId: null, view: OTHER_VIEW },
    ]);
    expect(clients).toHaveLength(1);
  });

  it('lets a resync in flight at connect land first, then repeats it', async () => {
    const client = open();
    transport.resync();

    await client.acceptConnect();

    // The table's own load is not cancelled by the connect, so the socket never delays the board.
    const first = httpTesting.expectOne('/api/matches/current');
    expect(first.cancelled).toBe(false);
    first.flush(VIEW);
    httpTesting.expectOne('/api/matches/current').flush(OTHER_VIEW);
    expect(views).toEqual([
      { requestId: null, view: VIEW },
      { requestId: null, view: OTHER_VIEW },
    ]);
  });

  it('publishes a move to /app/match.<kind> with its requestId and the UI language', async () => {
    const client = await connected();
    TestBed.inject(LanguageService).setLanguage('en');

    const requestId = transport.send({
      kind: 'play',
      matchId: MATCH_ID,
      turn: 3,
      instanceId: 7,
      target: { kind: 'PLAYER', side: 'OPPONENT' },
    });

    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(client.published).toHaveLength(1);
    const [frame] = client.published;
    expect(frame.destination).toBe('/app/match.play');
    expect(JSON.parse(frame.body ?? '')).toEqual({
      matchId: MATCH_ID,
      turn: 3,
      instanceId: 7,
      target: { kind: 'PLAYER', side: 'OPPONENT' },
      requestId,
    });
    expect(frame.headers).toEqual({ 'content-type': 'application/json', 'Accept-Language': 'en' });
  });

  it('sends the language current at each move, so a switch applies without reconnecting', async () => {
    const client = await connected();
    const language = TestBed.inject(LanguageService);

    language.setLanguage('pl');
    transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    language.setLanguage('en');
    transport.send({ kind: 'attack', matchId: MATCH_ID, turn: 1, attackerId: 10, targetId: null });

    expect(client.published.map((frame) => frame.headers?.['Accept-Language'])).toEqual([
      'pl',
      'en',
    ]);
    expect(client.published.map((frame) => frame.destination)).toEqual([
      '/app/match.end-turn',
      '/app/match.attack',
    ]);
    expect(JSON.parse(client.published[1].body ?? '')).toEqual({
      matchId: MATCH_ID,
      turn: 1,
      attackerId: 10,
      targetId: null,
      requestId: expect.any(String),
    });
    expect(clients).toHaveLength(1);
  });

  it('gives every move its own requestId', async () => {
    await connected();

    const first = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    const second = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });

    expect(first).not.toBe(second);
  });

  it('emits pushed views with the requestId they carry', async () => {
    const client = await connected();
    const requestId = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 3 });

    client.deliver(MATCH_QUEUE, { requestId, view: VIEW });
    client.deliver(MATCH_QUEUE, { requestId: null, view: OTHER_VIEW });

    expect(views).toEqual([
      { requestId, view: VIEW },
      { requestId: null, view: OTHER_VIEW },
    ]);
  });

  it('maps error queue frames to MatchError', async () => {
    const client = await connected();

    client.deliver(ERROR_QUEUE, { requestId: 'r1', code: 'STALE', message: 'Inna tura' });
    client.deliver(ERROR_QUEUE, { requestId: 'r2', code: 'REJECTED', message: 'Nie stać cię' });
    client.deliver(ERROR_QUEUE, { requestId: 'r3', code: 'NOT_FOUND', message: null });
    client.deliver(ERROR_QUEUE, { requestId: null, code: 'SOMETHING_NEW' });

    expect(errors).toEqual([
      { requestId: 'r1', code: 'STALE', message: 'Inna tura' },
      { requestId: 'r2', code: 'REJECTED', message: 'Nie stać cię' },
      { requestId: 'r3', code: 'NOT_FOUND', message: null },
      { requestId: null, code: 'FAILED', message: null },
    ]);
    expect(views).toEqual([]);
  });

  it('fails a move sent while the socket is down, after the caller has its requestId', async () => {
    const client = open();

    const requestId = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });

    expect(errors).toEqual([]);
    await Promise.resolve();
    expect(errors).toEqual([{ requestId, code: 'FAILED', message: null }]);
    expect(client.published).toEqual([]);
  });

  it('fails the moves still waiting for an answer when the socket drops', async () => {
    const client = await connected();
    const answered = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    const rejected = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    const waiting = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    client.deliver(MATCH_QUEUE, { requestId: answered, view: VIEW });
    client.deliver(ERROR_QUEUE, { requestId: rejected, code: 'REJECTED', message: 'Nie' });
    errors = [];

    client.dropSocket();
    client.dropSocket();

    expect(errors).toEqual([{ requestId: waiting, code: 'FAILED', message: null }]);
  });

  it('fails the moves still waiting for an answer on a STOMP ERROR frame', async () => {
    const client = await connected();
    const waiting = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });

    client.stompError();

    expect(errors).toEqual([{ requestId: waiting, code: 'FAILED', message: null }]);
  });

  it('maps a failed resync to an error without a requestId', async () => {
    await connected();

    transport.resync();
    httpTesting
      .expectOne('/api/matches/current')
      .flush('Not Found', { status: 404, statusText: 'Not Found' });
    transport.resync();
    httpTesting
      .expectOne('/api/matches/current')
      .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
    transport.resync();
    httpTesting
      .expectOne('/api/matches/current')
      .flush({ message: 'Awaria' }, { status: 500, statusText: 'Server Error' });

    expect(errors).toEqual([
      { requestId: null, code: 'NOT_FOUND', message: null },
      { requestId: null, code: 'UNAUTHORIZED', message: null },
      { requestId: null, code: 'FAILED', message: 'Awaria' },
    ]);
  });

  it('cancels a resync still in flight when a newer one starts', async () => {
    await connected();

    transport.resync();
    transport.resync();

    const requests = httpTesting.match('/api/matches/current');
    expect(requests.map((request) => request.cancelled)).toEqual([true, false]);
    requests[1].flush(OTHER_VIEW);
    expect(views).toEqual([{ requestId: null, view: OTHER_VIEW }]);
  });

  it('sends a resign to /app/match.resign without a turn', async () => {
    const client = await connected();

    const requestId = transport.send({ kind: 'resign', matchId: MATCH_ID });

    expect(client.published.map((frame) => frame.destination)).toEqual(['/app/match.resign']);
    expect(JSON.parse(client.published[0].body ?? '')).toEqual({ matchId: MATCH_ID, requestId });
  });

  it('probes the session after a connection attempt fails and stops retrying on 401', async () => {
    const client = open();

    await client.refuseConnect();
    // Another failed attempt while the probe is in flight does not probe again.
    await client.refuseConnect();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/me' })
      .flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(client.deactivations).toBe(1);
    // After signing in again the next use opens a new socket.
    transport.resync();
    expect(clients).toHaveLength(2);
    expect(clients[1].activations).toBe(1);
    httpTesting.expectOne('/api/matches/current').flush(VIEW);
  });

  it('keeps retrying when the session is fine (server restarting, network down)', async () => {
    const client = open();

    await client.refuseConnect();
    httpTesting.expectOne('/api/me').flush({ provider: 'github', displayName: 'Ada' });
    await client.refuseConnect();
    httpTesting
      .expectOne('/api/me')
      .flush('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });

    expect(client.deactivations).toBe(0);
    await client.acceptConnect();
    httpTesting.expectOne('/api/matches/current').flush(VIEW);
    expect(views).toEqual([{ requestId: null, view: VIEW }]);
  });

  it('does not probe the session when an established connection drops', async () => {
    const client = await connected();

    client.dropSocket();

    httpTesting.expectNone('/api/me');
    expect(client.deactivations).toBe(0);
  });

  it('closes the socket on disconnect and opens a new one on the next use', async () => {
    const client = await connected();

    transport.disconnect();

    expect(client.deactivations).toBe(1);
    transport.resync();
    expect(clients).toHaveLength(2);
    expect(clients[1].activations).toBe(1);
    httpTesting.expectOne('/api/matches/current').flush(VIEW);
  });
});
