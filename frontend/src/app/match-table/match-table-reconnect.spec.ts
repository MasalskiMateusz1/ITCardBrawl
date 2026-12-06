import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FakeStompClient, fakeStompClientFactory } from '../game/fake-stomp-client';
import { MatchView, Side } from '../game/match';
import { MatchTransport } from '../game/match-transport';
import {
  MATCH_QUEUE,
  STOMP_CLIENT_FACTORY,
  StompMatchTransport,
} from '../game/stomp-match-transport';
import { LANGUAGE_STORAGE_KEY } from '../i18n/language.service';
import { MatchTable } from './match-table';

const MATCH_ID = '00000000-0000-0000-0000-000000000001';
const CURRENT = '/api/matches/current';

/** A match at `version` on turn `turn` of `active`; no countdown, actions or replay. */
function matchView(version: number, turn: number, active: Side = 'PLAYER'): MatchView {
  return {
    matchId: MATCH_ID,
    version,
    status: 'IN_PROGRESS',
    turn: { number: turn, active, timeLimitSeconds: null, bonusSeconds: 0 },
    player: {
      faction: { id: 'developers', name: 'Developerzy' },
      hp: 30,
      maxHp: 30,
      budget: { current: 1, max: 1 },
      deckCount: 25,
      hand: [],
      board: [],
      activeEvents: [],
      graveyardCount: 0,
      lastEvent: null,
      graveyard: [],
    },
    opponent: {
      faction: { id: 'testers', name: 'Testerzy' },
      hp: 30,
      maxHp: 30,
      budget: { current: 0, max: 0 },
      deckCount: 24,
      handCount: 6,
      board: [],
      activeEvents: [],
      graveyardCount: 0,
      lastEvent: null,
      graveyard: [],
      profile: null,
    },
    result: null,
    log: [],
    replay: [],
    actions: [],
    fxMs: 0,
    mode: 'PVP',
    tutorial: null,
  };
}

/**
 * The table wired to the real `StompMatchTransport` and `HttpClient`: only the network edges are
 * faked (the stompjs client and `HttpTestingController`), so the reconnect resync itself is the
 * production code path.
 */
describe('MatchTable reconnect (real transport)', () => {
  let httpTesting: HttpTestingController;
  let clients: FakeStompClient[];

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    clients = [];
    await TestBed.configureTestingModule({
      imports: [MatchTable],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatchTransport, useClass: StompMatchTransport },
        { provide: STOMP_CLIENT_FACTORY, useValue: fakeStompClientFactory(clients) },
      ],
    }).compileComponents();
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.clear();
    httpTesting.verify();
  });

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function turnText(element: HTMLElement): string {
    return text(element.querySelector('.turn'));
  }

  /**
   * Renders the table on `match`, then lets the socket connect: the table's first load lands, and
   * the resync that follows the CONNECT answers the same state.
   */
  async function connected(
    match: MatchView,
  ): Promise<{ fixture: ComponentFixture<MatchTable>; client: FakeStompClient }> {
    const fixture = TestBed.createComponent(MatchTable);
    await fixture.whenStable();
    const client = clients[clients.length - 1];
    httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(match);
    await client.acceptConnect();
    httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(structuredClone(match));
    await fixture.whenStable();
    return { fixture, client };
  }

  /** The table's first load, with the socket not connected yet. */
  async function loaded(match: MatchView): Promise<{
    fixture: ComponentFixture<MatchTable>;
    client: FakeStompClient;
  }> {
    const fixture = TestBed.createComponent(MatchTable);
    await fixture.whenStable();
    httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(match);
    await fixture.whenStable();
    return { fixture, client: clients[clients.length - 1] };
  }

  function connectionNotice(element: HTMLElement): Element | null {
    return element.querySelector('app-notice');
  }

  /** The socket drops and stompjs reconnects; the transport's resync GET is left in flight. */
  async function dropAndReconnect(client: FakeStompClient): Promise<void> {
    client.dropSocket();
    await client.acceptConnect();
  }

  it('resyncs the board after the socket drops and reconnects, without a reload', async () => {
    const { fixture, client } = await connected(matchView(1, 1));
    const element = fixture.nativeElement as HTMLElement;
    expect(turnText(element)).toBe('Tura 1 — Twoja tura');

    await dropAndReconnect(client);
    httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(matchView(2, 2, 'OPPONENT'));
    await fixture.whenStable();

    expect(turnText(element)).toBe('Tura 2 — tura przeciwnika');
    expect(clients).toHaveLength(1);
  });

  it('keeps a newer push when the older reconnect GET lands after it', async () => {
    const { fixture, client } = await connected(matchView(1, 1));
    const element = fixture.nativeElement as HTMLElement;

    await dropAndReconnect(client);
    const resync = httpTesting.expectOne({ method: 'GET', url: CURRENT });
    client.deliver(MATCH_QUEUE, { requestId: null, view: matchView(3, 3) });
    await fixture.whenStable();
    expect(turnText(element)).toBe('Tura 3 — Twoja tura');

    resync.flush(matchView(2, 2, 'OPPONENT'));
    await fixture.whenStable();

    expect(turnText(element)).toBe('Tura 3 — Twoja tura');
  });

  it('shows a newer push that arrives after the reconnect GET landed', async () => {
    const { fixture, client } = await connected(matchView(1, 1));
    const element = fixture.nativeElement as HTMLElement;

    await dropAndReconnect(client);
    httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(matchView(2, 2, 'OPPONENT'));
    await fixture.whenStable();
    expect(turnText(element)).toBe('Tura 2 — tura przeciwnika');

    client.deliver(MATCH_QUEUE, { requestId: null, view: matchView(3, 3) });
    await fixture.whenStable();

    expect(turnText(element)).toBe('Tura 3 — Twoja tura');
  });

  it('clears "moveFailed" for a move the drop failed once the reconnect resync shows it applied', async () => {
    const { fixture, client } = await connected(matchView(1, 1));
    const element = fixture.nativeElement as HTMLElement;

    element.querySelector<HTMLButtonElement>('.end-turn')!.click();
    await fixture.whenStable();
    expect(client.published.map((frame) => frame.destination)).toEqual(['/app/match.end-turn']);

    // The server applied the move, but its answer is lost with the socket.
    client.dropSocket();
    await fixture.whenStable();
    expect(text(element.querySelector('.message'))).toBe(
      'Nie udało się wykonać ruchu — spróbuj ponownie.',
    );

    await client.acceptConnect();
    httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(matchView(2, 2, 'OPPONENT'));
    await fixture.whenStable();

    expect(turnText(element)).toBe('Tura 2 — tura przeciwnika');
    expect(element.querySelector('.message')).toBeNull();
  });

  describe('connection notice', () => {
    const RECONNECTING = 'Utracono połączenie z grą — przywracamy je…';

    it('is hidden before the first connect', async () => {
      const { fixture } = await loaded(matchView(1, 1));
      const element = fixture.nativeElement as HTMLElement;

      expect(turnText(element)).toBe('Tura 1 — Twoja tura');
      expect(connectionNotice(element)).toBeNull();
    });

    it('is hidden when the first connect is refused', async () => {
      const { fixture, client } = await loaded(matchView(1, 1));
      const element = fixture.nativeElement as HTMLElement;

      await client.refuseConnect();
      // The transport probes the session after a refused attempt; it is still signed in.
      httpTesting
        .expectOne({ method: 'GET', url: '/api/me' })
        .flush({ provider: 'github', displayName: 'Ada' });
      await fixture.whenStable();

      expect(connectionNotice(element)).toBeNull();
    });

    it('is shown while an established socket is down', async () => {
      const { fixture, client } = await connected(matchView(1, 1));
      const element = fixture.nativeElement as HTMLElement;
      expect(connectionNotice(element)).toBeNull();

      client.dropSocket();
      await fixture.whenStable();

      const notice = connectionNotice(element);
      expect(text(notice)).toBe(RECONNECTING);
      expect(notice?.getAttribute('role')).toBe('alert');
    });

    it('is hidden again after the reconnect', async () => {
      const { fixture, client } = await connected(matchView(1, 1));
      const element = fixture.nativeElement as HTMLElement;
      client.dropSocket();
      await fixture.whenStable();
      expect(text(connectionNotice(element))).toBe(RECONNECTING);

      await client.acceptConnect();
      httpTesting.expectOne({ method: 'GET', url: CURRENT }).flush(matchView(2, 2, 'OPPONENT'));
      await fixture.whenStable();

      expect(connectionNotice(element)).toBeNull();
      expect(turnText(element)).toBe('Tura 2 — tura przeciwnika');
    });
  });
});
