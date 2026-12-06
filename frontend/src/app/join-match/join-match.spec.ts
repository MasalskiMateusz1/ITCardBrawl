import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { DeckSummary } from '../game/deck';
import { GameService } from '../game/game.service';
import { InviteDetails } from '../game/invite.service';
import { FactionSummary, MatchView } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { JoinMatch } from './join-match';

const FACTIONS: FactionSummary[] = [
  { id: 'developers', name: 'Developerzy', description: 'Szybki kod', keywords: [], showcase: [] },
  { id: 'testers', name: 'Testerzy', description: 'Pewna jakość', keywords: [], showcase: [] },
];

const FACTIONS_EN: FactionSummary[] = [
  { id: 'developers', name: 'Developers', description: 'Fast code', keywords: [], showcase: [] },
  { id: 'testers', name: 'Testers', description: 'Sure quality', keywords: [], showcase: [] },
];

const INVITE: InviteDetails = {
  hostName: 'Ada',
  hostAvatarUrl: 'https://example.com/ada.png',
  hostFactionId: 'testers',
  hostDeckName: 'Talia Ady',
  expiresAt: '2026-12-03T12:15:00Z',
};

/** Only the identity matters: the screen hands it to the table untouched. */
const JOINED = { matchId: 'pvp-1', mode: 'PVP', status: 'IN_PROGRESS' } as MatchView;

/** The player's decks: an invalid testers deck listed before the valid one, which is picked. */
const DECKS: DeckSummary[] = [
  { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-tst-broken', name: 'Stara', factionId: 'testers', cardCount: 30, valid: false },
  { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
];

describe('JoinMatch', () => {
  let httpTesting: HttpTestingController;
  let navigateByUrl: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'join/:code', component: JoinMatch }]),
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  /** Navigates to `/join/<code>` without answering anything yet. */
  async function navigate(code: string): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/join/${code}`, JoinMatch);
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    return harness;
  }

  /** Opens `/join/<code>` and answers the invite lookup (`invite`, or a status) and factions. */
  async function open(
    code: string,
    invite: InviteDetails | number = INVITE,
  ): Promise<{ harness: RouterTestingHarness; element: HTMLElement }> {
    const harness = await navigate(code);
    const lookup = httpTesting.expectOne({ method: 'GET', url: `/api/invites/${code}` });
    if (typeof invite === 'number') {
      lookup.flush({ message: 'Nie' }, { status: invite, statusText: 'Error' });
    } else {
      lookup.flush(invite);
    }
    httpTesting.expectOne('/api/factions').flush(FACTIONS);
    await harness.fixture.whenStable();
    return { harness, element: harness.routeNativeElement as HTMLElement };
  }

  /** Answers the deck list a tile click asks for. */
  function flushDecks(decks: DeckSummary[] = DECKS): void {
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(decks);
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function tiles(element: HTMLElement): HTMLButtonElement[] {
    return Array.from(element.querySelectorAll<HTMLButtonElement>('nav button.faction-tile'));
  }

  /** A faction tile by its accessible name ("Dołącz jako …"). */
  function tile(element: HTMLElement, name: string): HTMLButtonElement {
    const found = tiles(element).find((candidate) => candidate.getAttribute('aria-label') === name);
    expect(found, `tile "${name}"`).toBeDefined();
    return found!;
  }

  function notice(element: HTMLElement): Element | null {
    return element.querySelector('app-notice');
  }

  /** Clicks a tile and answers the join with an error status. */
  async function failJoin(
    harness: RouterTestingHarness,
    element: HTMLElement,
    name: string,
    status: number,
  ): Promise<void> {
    tile(element, name).click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites/ABC234/join' })
      .flush({ message: 'Nie' }, { status, statusText: 'Error' });
    await harness.fixture.whenStable();
  }

  it('has its own header with the Menu link, the eyebrow, the heading and the language switch', async () => {
    const { element } = await open('ABC234');

    const header = element.querySelector('header')!;
    expect(header.querySelector('app-language-switch [role="group"]')).not.toBeNull();
    const back = header.querySelector('a');
    expect(back?.getAttribute('href')).toBe('/');
    expect(back?.classList).toContain('btn');
    expect(text(back)).toBe('Menu');
    expect(text(header.querySelector('.faction-screen-eyebrow'))).toBe(
      'Gra ze znajomym · zaproszenie',
    );
    expect(text(header.querySelector('h1'))).toBe('Dołącz do partii');
    expect(element.querySelectorAll('a')).toHaveLength(1);
    expect(text(element.querySelector('footer'))).toContain('Kliknij frakcję');
  });

  it("names the host and the host's faction in its accent", async () => {
    const { element } = await open('ABC234');

    expect(text(element.querySelector('.invited-by'))).toBe('Zaprasza Cię: Ada');
    const hostFaction = element.querySelector('.host-faction');
    expect(text(hostFaction)).toBe('Frakcja zapraszającego: Testerzy');
    expect(hostFaction?.getAttribute('data-faction')).toBe('testers');
    expect(element.querySelector('.host img')?.getAttribute('src')).toBe(
      'https://example.com/ada.png',
    );
  });

  it('shows a tile per faction in a labelled nav, with no radio picker and no join button', async () => {
    const { element } = await open('ABC234');

    expect(element.querySelector('nav')?.getAttribute('aria-label')).toBe(
      'Wybierz frakcję, aby dołączyć do partii',
    );
    expect(tiles(element).map((candidate) => candidate.getAttribute('aria-label'))).toEqual([
      'Dołącz jako Developerzy',
      'Dołącz jako Testerzy',
    ]);
    expect(text(tile(element, 'Dołącz jako Developerzy').querySelector('.play'))).toBe('Dołącz');
    expect(element.querySelector('input[type="radio"], app-faction-picker')).toBeNull();
    expect(element.querySelectorAll('button:not(.faction-tile):not([aria-pressed])')).toHaveLength(
      0,
    );
  });

  it('joins with the clicked faction and opens the table', async () => {
    const { element } = await open('ABC234');

    tile(element, 'Dołącz jako Developerzy').click();
    flushDecks();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites/ABC234/join' });
    expect(request.request.body).toEqual({ deckId: 'deck-dev' });
    request.flush(JOINED, { status: 201, statusText: 'Created' });

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
    expect(TestBed.inject(GameService).takeStartedMatch()).toBe(JOINED);
  });

  it("keeps the host's faction available, as the backend allows the same faction", async () => {
    const { element } = await open('ABC234');

    const hosts = tile(element, 'Dołącz jako Testerzy');
    expect(hosts.disabled).toBe(false);
    hosts.click();
    flushDecks();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites/ABC234/join' });
    expect(request.request.body).toEqual({ deckId: 'deck-tst' });
    request.flush(JOINED, { status: 201, statusText: 'Created' });

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
  });

  it('disables every tile and labels the clicked one while joining', async () => {
    const { harness, element } = await open('ABC234');

    tile(element, 'Dołącz jako Developerzy').click();
    await harness.fixture.whenStable();

    expect(tiles(element).every((candidate) => candidate.disabled)).toBe(true);
    expect(text(tile(element, 'Dołącz jako Developerzy').querySelector('.play'))).toBe(
      'Dołączanie…',
    );
    expect(text(tile(element, 'Dołącz jako Testerzy').querySelector('.play'))).toBe('Dołącz');
    // A second click on a disabled tile sends nothing (verify() fails on a second POST).
    tile(element, 'Dołącz jako Testerzy').click();

    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites/ABC234/join' })
      .flush(JOINED, { status: 201, statusText: 'Created' });
  });

  it('shows a loading status until the invite and the factions arrive', async () => {
    const harness = await navigate('ABC234');
    const element = harness.routeNativeElement as HTMLElement;

    httpTesting.expectOne({ method: 'GET', url: '/api/invites/ABC234' }).flush(INVITE);
    await harness.fixture.whenStable();
    expect(text(element.querySelector('.loading[role="status"]'))).toBe('Wczytywanie zaproszenia…');
    expect(element.querySelector('nav')).toBeNull();

    httpTesting.expectOne('/api/factions').flush(FACTIONS);
    await harness.fixture.whenStable();

    expect(element.querySelector('.loading')).toBeNull();
    expect(tiles(element)).toHaveLength(2);
  });

  it('says the invite is gone for an unknown or expired code, with no way to join', async () => {
    const { element } = await open('GONE22', 404);

    expect(notice(element)?.classList).toContain('danger');
    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('To zaproszenie wygasło albo nie istnieje.');
    expect(element.querySelector('nav')).toBeNull();
    expect(element.querySelector('.loading')).toBeNull();
    expect(element.querySelector('app-faction-picker')).toBeNull();
    expect(text(element.querySelector('footer'))).toBe(
      'Poproś znajomego o nowe zaproszenie albo wróć do menu.',
    );
  });

  it('keeps a failed invite lookup retryable: not "gone" unless the server says 404', async () => {
    const { element } = await open('ABC234', 500);

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('Nie udało się wczytać zaproszenia — odśwież stronę.');
    expect(element.querySelector('nav')).toBeNull();
    expect(text(element.querySelector('footer'))).toBe(
      'Kliknij frakcję, żeby od razu dołączyć. Możesz wybrać tę samą frakcję co zapraszający.',
    );
  });

  it('gives a bad request (400) the generic message, not "your own invite"', async () => {
    const { harness, element } = await open('ABC234');

    await failJoin(harness, element, 'Dołącz jako Testerzy', 400);

    expect(text(notice(element))).toBe('Nie udało się dołączyć — spróbuj ponownie.');
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
  });

  it('shows a notice and joins nothing without a valid deck of the faction', async () => {
    const { harness, element } = await open('ABC234');

    tile(element, 'Dołącz jako Testerzy').click();
    flushDecks(DECKS.filter((deck) => deck.id !== 'deck-tst'));
    await harness.fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe(
      'Nie masz poprawnej talii tej frakcji — utwórz ją lub popraw w „Moje talie”.',
    );
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('tells a deck the server cannot find (404 DECK_NOT_FOUND) from a code that is gone', async () => {
    const { harness, element } = await open('ABC234');

    tile(element, 'Dołącz jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites/ABC234/join' })
      .flush(
        { code: 'DECK_NOT_FOUND', message: 'Nie znaleziono talii', problems: [] },
        { status: 404, statusText: 'Not Found' },
      );
    await harness.fixture.whenStable();

    expect(text(notice(element))).toContain('Nie masz poprawnej talii tej frakcji');
    expect(tiles(element)).toHaveLength(2);
  });

  it('says the invite expired when it runs out before joining', async () => {
    const { harness, element } = await open('ABC234');

    await failJoin(harness, element, 'Dołącz jako Developerzy', 404);

    expect(text(notice(element))).toBe('To zaproszenie wygasło albo nie istnieje.');
    expect(element.querySelector('nav')).toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('tells the host they opened their own invite, and re-enables the tiles', async () => {
    const { harness, element } = await open('ABC234');

    await failJoin(harness, element, 'Dołącz jako Testerzy', 422);

    expect(notice(element)?.classList).toContain('danger');
    expect(text(notice(element))).toBe('To Twoje zaproszenie — wyślij link znajomemu.');
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('says so when either player is already in a match against another player', async () => {
    const { harness, element } = await open('ABC234');

    await failJoin(harness, element, 'Dołącz jako Testerzy', 409);

    expect(text(notice(element))).toBe('Ty albo zapraszający gracie już partię z innym graczem.');
    // Not the code's fault: the player may try again.
    expect(tiles(element)).toHaveLength(2);
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
  });

  it('shows an alert and re-enables the tiles when joining fails otherwise', async () => {
    const { harness, element } = await open('ABC234');

    await failJoin(harness, element, 'Dołącz jako Developerzy', 500);

    expect(notice(element)?.classList).toContain('danger');
    expect(text(notice(element))).toBe('Nie udało się dołączyć — spróbuj ponownie.');
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
    expect(text(tile(element, 'Dołącz jako Developerzy').querySelector('.play'))).toBe('Dołącz');
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('leaves a 401 to the auth interceptor: no message of its own', async () => {
    const { harness, element } = await open('ABC234');

    await failJoin(harness, element, 'Dołącz jako Developerzy', 401);

    expect(notice(element)).toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('shows an alert when the factions fail to load', async () => {
    const harness = await navigate('ABC234');
    httpTesting.expectOne({ method: 'GET', url: '/api/invites/ABC234' }).flush(INVITE);
    httpTesting
      .expectOne('/api/factions')
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await harness.fixture.whenStable();
    const element = harness.routeNativeElement as HTMLElement;

    expect(text(notice(element))).toBe('Nie udało się wczytać frakcji — odśwież stronę.');
    expect(element.querySelector('.loading')).toBeNull();
    expect(tiles(element)).toHaveLength(0);
  });

  it('refetches the factions on a language change, cancelling a request still in flight', async () => {
    const { harness, element } = await open('ABC234');
    const language = TestBed.inject(LanguageService);

    language.setLanguage('en');
    await harness.fixture.whenStable();
    language.setLanguage('pl');
    await harness.fixture.whenStable();
    language.setLanguage('en');
    await harness.fixture.whenStable();

    const requests = httpTesting.match('/api/factions');
    expect(requests.map((request) => request.cancelled)).toEqual([true, true, false]);
    requests[2].flush(FACTIONS_EN);
    await harness.fixture.whenStable();

    expect(tile(element, 'Join as Testers')).toBeDefined();
    expect(text(element.querySelector('.host-faction'))).toBe('Their faction: Testers');
    expect(element.textContent).not.toContain('Testerzy');
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const { element } = await open('GONE22', 404);

    expect(text(element.querySelector('h1'))).toBe('Join the match');
    expect(text(notice(element))).toBe('This invite has expired or does not exist.');
    expect(text(element.querySelector('a'))).toBe('Menu');
  });

  it('names the host in English', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const { element } = await open('ABC234');

    expect(text(element.querySelector('.invited-by'))).toBe('Ada invites you');
    expect(text(element.querySelector('.host-faction'))).toBe('Their faction: Testerzy');
    expect(tile(element, 'Join as Testerzy')).toBeDefined();
  });
});
