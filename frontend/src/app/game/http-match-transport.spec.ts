import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { HttpMatchTransport } from './http-match-transport';
import { MatchError, MatchErrorCode, MatchPush, MatchView } from './match';

const MATCH_ID = '00000000-0000-0000-0000-000000000001';

/** Only the identity matters here: the transport passes the view through untouched. */
const VIEW = { matchId: MATCH_ID, turn: { number: 3 } } as MatchView;

describe('HttpMatchTransport', () => {
  let httpTesting: HttpTestingController;
  let transport: HttpMatchTransport;
  let views: MatchPush[];
  let errors: MatchError[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpMatchTransport],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    transport = TestBed.inject(HttpMatchTransport);
    views = [];
    errors = [];
    transport.views.subscribe((push) => views.push(push));
    transport.errors.subscribe((error) => errors.push(error));
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('posts a play move and emits the response with its requestId', () => {
    const requestId = transport.send({
      kind: 'play',
      matchId: MATCH_ID,
      turn: 3,
      instanceId: 7,
      target: { kind: 'PLAYER', side: 'OPPONENT' },
    });

    const request = httpTesting.expectOne({ method: 'POST', url: `/api/matches/${MATCH_ID}/play` });
    expect(request.request.body).toEqual({
      turn: 3,
      instanceId: 7,
      target: { kind: 'PLAYER', side: 'OPPONENT' },
    });
    expect(views).toEqual([]);
    request.flush(VIEW);

    expect(views).toEqual([{ requestId, view: VIEW }]);
    expect(errors).toEqual([]);
  });

  it('posts an attack move', () => {
    const requestId = transport.send({
      kind: 'attack',
      matchId: MATCH_ID,
      turn: 5,
      attackerId: 10,
      targetId: null,
    });

    const request = httpTesting.expectOne({
      method: 'POST',
      url: `/api/matches/${MATCH_ID}/attack`,
    });
    expect(request.request.body).toEqual({ turn: 5, attackerId: 10, targetId: null });
    request.flush(VIEW);

    expect(views).toEqual([{ requestId, view: VIEW }]);
  });

  it('posts an end of turn', () => {
    const requestId = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 2 });

    const request = httpTesting.expectOne({
      method: 'POST',
      url: `/api/matches/${MATCH_ID}/end-turn`,
    });
    expect(request.request.body).toEqual({ turn: 2 });
    request.flush(VIEW);

    expect(views).toEqual([{ requestId, view: VIEW }]);
  });

  it('gives every move its own requestId', () => {
    const first = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });
    const second = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });

    expect(first).not.toBe(second);
    const requests = httpTesting.match({
      method: 'POST',
      url: `/api/matches/${MATCH_ID}/end-turn`,
    });
    requests[1].flush(VIEW);
    requests[0].flush(VIEW);
    expect(views.map((push) => push.requestId)).toEqual([second, first]);
  });

  const statuses: [number, MatchErrorCode][] = [
    [409, 'STALE'],
    [400, 'REJECTED'],
    [404, 'NOT_FOUND'],
    [401, 'UNAUTHORIZED'],
    [500, 'FAILED'],
  ];

  for (const [status, code] of statuses) {
    it(`maps a move's HTTP ${status} to ${code} with its requestId`, () => {
      const requestId = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });

      httpTesting
        .expectOne({ method: 'POST', url: `/api/matches/${MATCH_ID}/end-turn` })
        .flush({ message: 'Komunikat' }, { status, statusText: 'Error' });

      expect(errors).toEqual([{ requestId, code, message: 'Komunikat' }]);
      expect(views).toEqual([]);
    });
  }

  it('maps a network failure to FAILED without a message', () => {
    const requestId = transport.send({ kind: 'end-turn', matchId: MATCH_ID, turn: 1 });

    httpTesting
      .expectOne({ method: 'POST', url: `/api/matches/${MATCH_ID}/end-turn` })
      .error(new ProgressEvent('error'));

    expect(errors).toEqual([{ requestId, code: 'FAILED', message: null }]);
  });

  it('resyncs with GET /current and emits the view without a requestId', () => {
    transport.resync();

    httpTesting.expectOne({ method: 'GET', url: '/api/matches/current' }).flush(VIEW);

    expect(views).toEqual([{ requestId: null, view: VIEW }]);
  });

  it('maps a failed resync to an error without a requestId', () => {
    transport.resync();

    httpTesting
      .expectOne({ method: 'GET', url: '/api/matches/current' })
      .flush('Not Found', { status: 404, statusText: 'Not Found' });

    expect(errors).toEqual([{ requestId: null, code: 'NOT_FOUND', message: null }]);
  });

  it('cancels a resync still in flight when a newer one starts', () => {
    transport.resync();
    transport.resync();
    transport.resync();

    const requests = httpTesting.match({ method: 'GET', url: '/api/matches/current' });
    expect(requests.map((request) => request.cancelled)).toEqual([true, true, false]);
    requests[2].flush(VIEW);

    expect(views).toEqual([{ requestId: null, view: VIEW }]);
  });
});
