import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { GameService } from './game.service';
import { MatchView } from './match';

describe('GameService', () => {
  let service: GameService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(GameService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('starts the tutorial with a bodiless POST and returns its view', () => {
    const view = {
      matchId: 'tutorial-1',
      mode: 'TUTORIAL',
      tutorial: { step: 'BUDGET_AND_RUSH', highlights: [], endTurnAllowed: false, params: {} },
    } as unknown as MatchView;
    let received: MatchView | undefined;

    service.startTutorial().subscribe((match) => (received = match));

    const request = httpTesting.expectOne('/api/matches/tutorial');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toBeNull();
    request.flush(view);
    expect(received).toEqual(view);
  });

  it('passes a 409 (a match with a friend in progress) on to the caller', () => {
    let status: number | undefined;

    service.startTutorial().subscribe({ error: (error) => (status = error.status) });

    httpTesting
      .expectOne('/api/matches/tutorial')
      .flush('Gracz jest w trakcie partii z innym graczem', {
        status: 409,
        statusText: 'Conflict',
      });
    expect(status).toBe(409);
  });
});
