import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { DeckSummary } from '../game/deck';
import { GameService } from '../game/game.service';
import { RULES } from '../game/rules';
import { CardFaceView, FactionSummary, MatchView } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { NewMatch } from './new-match';

function character(cardId: string, name: string, faction: string): CardFaceView {
  return {
    cardId,
    name,
    type: 'CHARACTER',
    cost: 3,
    faction,
    attack: 2,
    health: 3,
    ability: { keyword: 'GUARD', text: 'Przeciwnik musi najpierw zaatakować tę postać.' },
    duration: null,
    effects: [],
    text: 'Opis.',
  };
}

function event(cardId: string, name: string, faction: string): CardFaceView {
  return {
    cardId,
    name,
    type: 'EVENT',
    cost: 2,
    faction,
    attack: null,
    health: null,
    ability: null,
    duration: 0,
    effects: [{ kind: 'PLAYER_DAMAGE', scope: 'OPPONENT', amount: 2, text: 'Zadaje 2 obrażenia.' }],
    text: 'Opis.',
  };
}

const FACTIONS: FactionSummary[] = [
  {
    id: 'developers',
    name: 'Developerzy',
    description: 'Budują szybko.',
    keywords: ['Szarża', 'Ochrona'],
    showcase: [
      character('dev-tech-lead', 'Tech Lead', 'developers'),
      character('dev-junior', 'Junior Developer', 'developers'),
      event('dev-force-push', 'git push --force', 'developers'),
    ],
  },
  {
    id: 'testers',
    name: 'Testerzy',
    description: 'Znajdują każdy błąd.',
    keywords: ['Ochrona'],
    showcase: [
      character('tst-qa-lead', 'QA Lead', 'testers'),
      character('tst-intern', 'Stażysta QA', 'testers'),
      event('tst-edge-case', 'Przypadek brzegowy', 'testers'),
    ],
  },
];

const FACTIONS_EN: FactionSummary[] = [
  {
    id: 'developers',
    name: 'Developers',
    description: 'They build fast.',
    keywords: ['Rush', 'Guard'],
    showcase: [],
  },
  {
    id: 'testers',
    name: 'Testers',
    description: 'They find every bug.',
    keywords: ['Guard'],
    showcase: [],
  },
];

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

/** The player's decks: an invalid testers deck listed before the valid one, which is picked. */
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

  async function renderWithFactions(): Promise<ComponentFixture<NewMatch>> {
    const fixture = await render();
    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush(FACTIONS);
    await fixture.whenStable();
    return fixture;
  }

  /** Answers the deck list a tile click asks for. */
  function flushDecks(decks: DeckSummary[] = DECKS): void {
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(decks);
  }

  function tiles(fixture: ComponentFixture<NewMatch>): HTMLButtonElement[] {
    const element = fixture.nativeElement as HTMLElement;
    return Array.from(element.querySelectorAll<HTMLButtonElement>('nav button.faction-tile'));
  }

  /** A faction tile by its accessible name ("Zagraj jako …"). */
  function tile(fixture: ComponentFixture<NewMatch>, name: string): HTMLButtonElement {
    const found = tiles(fixture).find((candidate) => candidate.getAttribute('aria-label') === name);
    expect(found, `tile "${name}"`).toBeDefined();
    return found!;
  }

  it('renders a tile per faction with name, description and keyword chips', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    expect(tiles(fixture).length).toBe(2);
    const developers = tile(fixture, 'Zagraj jako Developerzy');
    expect(developers.type).toBe('button');
    expect(developers.getAttribute('data-faction')).toBe('developers');
    expect(developers.textContent).toContain('Developerzy');
    expect(developers.textContent).toContain('Budują szybko.');
    expect(
      Array.from(developers.querySelectorAll('.keywords .keyword')).map((chip) =>
        chip.textContent?.trim(),
      ),
    ).toEqual(['Szarża', 'Ochrona']);
    expect(tile(fixture, 'Zagraj jako Testerzy').textContent).toContain('Znajdują każdy błąd.');
    expect(element.querySelector('h1')?.textContent).toContain('Wybierz frakcję');
    expect(element.querySelector('nav')?.getAttribute('aria-label')).toBe(
      'Wybierz frakcję, aby rozpocząć partię',
    );
  });

  it('renders the showcase cards with their card ids, the first in full and the rest compact', async () => {
    const fixture = await renderWithFactions();
    const cards = Array.from(
      tile(fixture, 'Zagraj jako Testerzy').querySelectorAll<HTMLElement>('app-card'),
    );

    expect(cards.map((card) => card.querySelector('img')?.getAttribute('src'))).toEqual([
      '/media/cards/tst-qa-lead.webp',
      '/media/cards/tst-intern.webp',
      '/media/cards/tst-edge-case.webp',
    ]);
    expect(cards.map((card) => card.classList.contains('compact'))).toEqual([false, true, true]);
    expect(cards[0].textContent).toContain('QA Lead');
  });

  it('hides the showcase from assistive tech and keeps the tile free of focusable content', async () => {
    const fixture = await renderWithFactions();

    for (const candidate of tiles(fixture)) {
      expect(candidate.querySelector('.showcase')?.getAttribute('aria-hidden')).toBe('true');
      expect(candidate.querySelector('a, button, input, [tabindex]')).toBeNull();
    }
  });

  it('starts the match with the first valid deck of the clicked faction and navigates to /match', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithFactions();

    tile(fixture, 'Zagraj jako Testerzy').click();
    flushDecks();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/matches' });
    expect(request.request.body).toEqual({ deckId: 'deck-tst' });
    request.flush(MATCH, { status: 201, statusText: 'Created' });

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
  });

  it('hands the start response to the table before navigating', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const setStartedMatch = vi.spyOn(TestBed.inject(GameService), 'setStartedMatch');
    const fixture = await renderWithFactions();

    tile(fixture, 'Zagraj jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush(MATCH, { status: 201, statusText: 'Created' });

    expect(setStartedMatch).toHaveBeenCalledWith(MATCH);
    expect(setStartedMatch.mock.invocationCallOrder[0]).toBeLessThan(
      navigateByUrl.mock.invocationCallOrder[0],
    );
    expect(TestBed.inject(GameService).takeStartedMatch()).toEqual(MATCH);
  });

  it('disables every tile and labels the clicked one while the request is in flight', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithFactions();

    tile(fixture, 'Zagraj jako Developerzy').click();
    await fixture.whenStable();

    expect(tiles(fixture).every((candidate) => candidate.disabled)).toBe(true);
    expect(tile(fixture, 'Zagraj jako Developerzy').querySelector('.play')?.textContent).toContain(
      'Rozpoczynanie…',
    );
    // The other tiles show no pill: there is no idle "Zagraj" label.
    expect(tile(fixture, 'Zagraj jako Testerzy').querySelector('.play')).toBeNull();
    // A second click on a disabled tile sends nothing (verify() fails on a second request).
    tile(fixture, 'Zagraj jako Testerzy').click();

    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush(MATCH, { status: 201, statusText: 'Created' });
  });

  it('shows an alert and re-enables the tiles when starting fails with 500', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    tile(fixture, 'Zagraj jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(navigateByUrl).not.toHaveBeenCalled();
    const notice = element.querySelector('app-notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('Nie udało się rozpocząć partii — spróbuj ponownie.');
    expect(tiles(fixture).every((candidate) => !candidate.disabled)).toBe(true);
    expect(tile(fixture, 'Zagraj jako Developerzy').querySelector('.play')).toBeNull();
  });

  it('shows a notice and starts nothing when the player has no valid deck of the faction', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    tile(fixture, 'Zagraj jako Testerzy').click();
    flushDecks(DECKS.filter((deck) => deck.id !== 'deck-tst'));
    await fixture.whenStable();

    expect(navigateByUrl).not.toHaveBeenCalled();
    const notice = element.querySelector('app-notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain(
      'Nie masz poprawnej talii tej frakcji — utwórz ją lub popraw w „Moje talie”.',
    );
    expect(tiles(fixture).every((candidate) => !candidate.disabled)).toBe(true);
  });

  it('shows the no-deck notice when the server refuses the deck as invalid', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    tile(fixture, 'Zagraj jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/matches' })
      .flush(
        { code: 'DECK_INVALID', message: 'Talia nie spełnia już zasad gry', problems: [] },
        { status: 409, statusText: 'Conflict' },
      );
    await fixture.whenStable();

    expect(element.querySelector('app-notice')?.textContent).toContain(
      'Nie masz poprawnej talii tej frakcji',
    );
  });

  it('shows the start error when the deck list fails to load', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    tile(fixture, 'Zagraj jako Developerzy').click();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(element.querySelector('app-notice')?.textContent).toContain(
      'Nie udało się rozpocząć partii — spróbuj ponownie.',
    );
  });

  it('shows an error when the factions fail to load with 500', async () => {
    const fixture = await render();

    httpTesting
      .expectOne({ method: 'GET', url: '/api/factions' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    const notice = (fixture.nativeElement as HTMLElement).querySelector('app-notice');
    expect(notice?.getAttribute('role')).toBe('alert');
    expect(notice?.textContent).toContain('Nie udało się wczytać frakcji — odśwież stronę.');
  });

  it('shows a loading status, not an empty grid, until the factions arrive', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    const loading = element.querySelector('p.loading');
    expect(loading?.getAttribute('role')).toBe('status');
    expect(loading?.textContent).toContain('Wczytywanie frakcji…');
    expect(element.querySelector('nav')).toBeNull();
    expect(element.querySelector('p.empty')).toBeNull();

    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush(FACTIONS);
    await fixture.whenStable();

    expect(element.querySelector('p.loading')).toBeNull();
    expect(tiles(fixture).length).toBe(2);
  });

  it('shows the empty-state text instead of the grid when the server lists no factions', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush([]);
    await fixture.whenStable();

    expect(element.querySelector('p.empty')?.textContent).toContain(
      'Brak frakcji do wyboru — spróbuj ponownie później.',
    );
    expect(element.querySelector('nav')).toBeNull();
    expect(element.querySelector('p.loading')).toBeNull();
    expect(element.querySelector('app-notice')).toBeNull();
  });

  it('shows only the alert, neither loading nor empty text, when the factions fail to load', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    httpTesting
      .expectOne({ method: 'GET', url: '/api/factions' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(element.querySelector('app-notice')?.getAttribute('role')).toBe('alert');
    expect(element.querySelector('p.loading')).toBeNull();
    expect(element.querySelector('p.empty')).toBeNull();
    expect(element.querySelector('nav')).toBeNull();
  });

  it('links back to the lobby from the Menu link', async () => {
    const element = (await renderWithFactions()).nativeElement as HTMLElement;

    const link = Array.from(element.querySelectorAll('a')).find((candidate) =>
      candidate.textContent?.includes('Menu'),
    );
    expect(link?.getAttribute('href')).toBe('/');
  });

  it('takes the deck size in the deck line from the RULES mirror', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('.deck')?.textContent).toContain(
      `Twoja talia ${RULES.deckSize} kart`,
    );
  });

  it('offers the language switch in the header', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('header app-language-switch [role="group"]')).not.toBeNull();
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');
    const fixture = await render();
    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush(FACTIONS_EN);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toContain('Choose your faction');
    expect(element.textContent).toContain('New match · against the computer');
    expect(tile(fixture, 'Play as Developers')).toBeTruthy();
    expect(element.querySelector('a')?.textContent).toContain('Menu');
    expect(element.textContent).toContain('Click a faction to start right away.');
  });

  it('refetches the factions once on a language change', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    httpTesting.expectOne({ method: 'GET', url: '/api/factions' }).flush(FACTIONS_EN);
    await fixture.whenStable();

    expect(element.querySelector('h1')?.textContent).toContain('Choose your faction');
    expect(tile(fixture, 'Play as Testers').textContent).toContain('They find every bug.');
    expect(element.textContent).not.toContain('Testerzy');
    expect(tiles(fixture).every((candidate) => !candidate.disabled)).toBe(true);
  });

  it('cancels in-flight factions requests on rapid language switches and renders only the last', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    const language = TestBed.inject(LanguageService);

    language.setLanguage('en');
    await fixture.whenStable();
    language.setLanguage('pl');
    await fixture.whenStable();

    const requests = httpTesting.match({ method: 'GET', url: '/api/factions' });
    expect(requests.length).toBe(3);
    expect(requests[0].cancelled).toBe(true);
    expect(requests[1].cancelled).toBe(true);
    expect(requests[2].cancelled).toBe(false);
    requests[2].flush(FACTIONS);
    await fixture.whenStable();

    expect(element.textContent).toContain('Developerzy');
    expect(element.textContent).not.toContain('Developers');
  });

  it('drops the Polish factions when the refetch after switching fails', async () => {
    const fixture = await renderWithFactions();
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/factions' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(tiles(fixture).length).toBe(0);
    expect(element.textContent).not.toContain('Testerzy');
    expect(element.textContent).toContain('Could not load factions — refresh the page.');
  });

  it('shows a factions load error in English after switching from Polish', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    httpTesting
      .expectOne({ method: 'GET', url: '/api/factions' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    expect(element.textContent).toContain('Nie udało się wczytać frakcji — odśwież stronę.');

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(element.textContent).toContain('Could not load factions — refresh the page.');
    httpTesting
      .expectOne({ method: 'GET', url: '/api/factions' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    expect(element.textContent).toContain('Could not load factions — refresh the page.');
  });
});
