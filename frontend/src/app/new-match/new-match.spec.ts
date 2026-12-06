import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { DeckSummary } from '../game/deck';
import { GameService } from '../game/game.service';
import { MatchView } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { NewMatch } from './new-match';

const MATCH: MatchView = {
  matchId: '00000000-0000-0000-0000-000000000001',
  version: 0,
  status: 'IN_PROGRESS',
  turn: { number: 1, active: 'PLAYER', timeLimitSeconds: null, bonusSeconds: 0 },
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
    deckCount: 25,
    handCount: 5,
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
  mode: 'COMPUTER',
  tutorial: null,
};

/** The player's decks: two valid ones and one the catalog broke. */
const DECKS: DeckSummary[] = [
  { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-tst-broken', name: 'Stara', factionId: 'testers', cardCount: 30, valid: false },
  { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
];

describe('NewMatch', () => {
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({
      imports: [NewMatch],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  async function render(): Promise<ComponentFixture<NewMatch>> {
    const fixture = TestBed.createComponent(NewMatch);
    await fixture.whenStable();
    return fixture;
  }

  async function renderWithDecks(
    decks: DeckSummary[] = DECKS,
  ): Promise<ComponentFixture<NewMatch>> {
    const fixture = await render();
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(decks);
    await fixture.whenStable();
    return fixture;
  }

  function decks(fixture: ComponentFixture<NewMatch>): HTMLButtonElement[] {
    const element = fixture.nativeElement as HTMLElement;
    return Array.from(element.querySelectorAll<HTMLButtonElement>('app-deck-list button.deck'));
  }

  /** A deck button by its accessible name ("Graj: …"). */
  function deck(fixture: ComponentFixture<NewMatch>, name: string): HTMLButtonElement {
    const found = decks(fixture).find((candidate) => candidate.getAttribute('aria-label') === name);
    expect(found, `deck "${name}"`).toBeDefined();
    return found!;
  }

  it('lists the player decks to play with', async () => {
    const fixture = await renderWithDecks();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toContain('Wybierz talię');
    expect(decks(fixture).map((candidate) => candidate.getAttribute('aria-label'))).toEqual([
      'Graj: Developerzy',
      'Graj: Stara',
      'Graj: Testerzy',
    ]);
    expect(deck(fixture, 'Graj: Stara').disabled).toBe(true);
    expect(element.querySelector('app-deck-list a')?.getAttribute('href')).toBe('/decks');
    // The faction tiles are gone: the deck is the choice.
    expect(element.querySelector('.faction-tile')).toBeNull();
  });

  it('starts the match with the picked deck and navigates to /match', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithDecks();

    deck(fixture, 'Graj: Testerzy').click();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/matches' });
    expect(request.request.body).toEqual({ deckId: 'deck-tst' });
    request.flush(MATCH, { status: 201, statusText: 'Created' });

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
  });

  it('hands the start response to the table before navigating', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const setStartedMatch = vi.spyOn(TestBed.inject(GameService), 'setStartedMatch');
    const fixture = await renderWithDecks();

    deck(fixture, 'Graj: Developerzy').click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush(MATCH, { status: 201, statusText: 'Created' });

    expect(setStartedMatch).toHaveBeenCalledWith(MATCH);
    expect(setStartedMatch.mock.invocationCallOrder[0]).toBeLessThan(
      navigateByUrl.mock.invocationCallOrder[0],
    );
    expect(TestBed.inject(GameService).takeStartedMatch()).toEqual(MATCH);
  });

  it('disables every deck and labels the picked one while the request is in flight', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithDecks();

    deck(fixture, 'Graj: Developerzy').click();
    await fixture.whenStable();

    expect(decks(fixture).every((candidate) => candidate.disabled)).toBe(true);
    expect(
      deck(fixture, 'Rozpoczynanie…: Developerzy').querySelector('.pill')?.textContent,
    ).toContain('Rozpoczynanie…');
    // A second click on a disabled deck sends nothing (verify() fails on a second request).
    deck(fixture, 'Graj: Testerzy').click();

    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush(MATCH, { status: 201, statusText: 'Created' });
  });

  it('shows an alert and re-enables the decks when starting fails with 500', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithDecks();
    const element = fixture.nativeElement as HTMLElement;

    deck(fixture, 'Graj: Developerzy').click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(navigateByUrl).not.toHaveBeenCalled();
    const notice = element.querySelector('app-notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('Nie udało się rozpocząć partii — spróbuj ponownie.');
    expect(deck(fixture, 'Graj: Developerzy').disabled).toBe(false);
    expect(deck(fixture, 'Graj: Testerzy').disabled).toBe(false);
  });

  it.each([
    ['DECK_INVALID', 409, 'Conflict'],
    ['DECK_NOT_FOUND', 404, 'Not Found'],
  ] as const)(
    'says the deck is unavailable on %s and reloads the list without it',
    async (code, status, statusText) => {
      const fixture = await renderWithDecks();
      const element = fixture.nativeElement as HTMLElement;

      deck(fixture, 'Graj: Developerzy').click();
      httpTesting
        .expectOne({ method: 'POST', url: '/api/matches' })
        .flush({ code, message: 'Talia', problems: [] }, { status, statusText });
      httpTesting
        .expectOne({ method: 'GET', url: '/api/decks' })
        .flush(DECKS.filter((summary) => summary.id !== 'deck-dev'));
      await fixture.whenStable();

      expect(element.querySelector('app-notice')?.textContent).toContain(
        'Tej talii nie można już użyć — wybierz inną.',
      );
      expect(decks(fixture).map((button) => button.getAttribute('aria-label'))).not.toContain(
        'Graj: Developerzy',
      );
    },
  );

  it('shows a loading status, not the list, until the decks arrive', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    const loading = element.querySelector('p.loading');
    expect(loading?.getAttribute('role')).toBe('status');
    expect(loading?.textContent).toContain('Wczytywanie talii…');
    expect(element.querySelector('app-deck-list')).toBeNull();

    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();

    expect(element.querySelector('p.loading')).toBeNull();
    expect(decks(fixture).length).toBe(3);
  });

  it('shows only the alert, no list, when the decks fail to load', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    const notice = element.querySelector('app-notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('Nie udało się wczytać talii — odśwież stronę.');
    expect(element.querySelector('p.loading')).toBeNull();
    expect(element.querySelector('app-deck-list')).toBeNull();
  });

  it('links back to the lobby from the Menu link', async () => {
    const element = (await renderWithDecks()).nativeElement as HTMLElement;

    const link = Array.from(element.querySelectorAll('a')).find((candidate) =>
      candidate.textContent?.includes('Menu'),
    );
    expect(link?.getAttribute('href')).toBe('/');
  });

  it('offers the language switch in the header', async () => {
    const fixture = await renderWithDecks();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('header app-language-switch [role="group"]')).not.toBeNull();
  });

  it('switches to English without fetching the decks again', async () => {
    const fixture = await renderWithDecks();
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(element.querySelector('h1')?.textContent).toContain('Choose your deck');
    expect(element.textContent).toContain('New match · against the computer');
    expect(deck(fixture, 'Play: Testerzy').querySelector('.faction')?.textContent).toBe('Testers');
    expect(element.textContent).toContain('Click a deck to start right away.');
    // verify() in afterEach fails on a second GET /api/decks.
  });
});
