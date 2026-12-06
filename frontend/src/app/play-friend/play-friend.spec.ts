import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FakeMatchTransport } from '../game/fake-match-transport';
import { DeckSummary } from '../game/deck';
import { GameService } from '../game/game.service';
import { Invite } from '../game/invite.service';
import { FactionSummary, MatchView } from '../game/match';
import { MatchTransport } from '../game/match-transport';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { PlayFriend } from './play-friend';

const FACTIONS: FactionSummary[] = [
  { id: 'developers', name: 'Developerzy', description: 'Szybki kod', keywords: [], showcase: [] },
  { id: 'testers', name: 'Testerzy', description: 'Pewna jakość', keywords: [], showcase: [] },
];

const FACTIONS_EN: FactionSummary[] = [
  { id: 'developers', name: 'Developers', description: 'Fast code', keywords: [], showcase: [] },
  { id: 'testers', name: 'Testers', description: 'Sure quality', keywords: [], showcase: [] },
];

/** Only what the screen reads of a pushed view. */
function view(mode: MatchView['mode'], status: MatchView['status']): MatchView {
  return { matchId: 'pvp-1', mode, status } as MatchView;
}

/** The player's decks: an invalid testers deck listed before the valid one, which is picked. */
const DECKS: DeckSummary[] = [
  { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-tst-broken', name: 'Stara', factionId: 'testers', cardCount: 30, valid: false },
  { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
];

describe('PlayFriend', () => {
  let httpTesting: HttpTestingController;
  let transport: FakeMatchTransport;
  let navigate: ReturnType<typeof vi.spyOn>;
  let navigateByUrl: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    transport = new FakeMatchTransport();
    await TestBed.configureTestingModule({
      imports: [PlayFriend],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatchTransport, useValue: transport },
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    transport.verify();
    httpTesting.verify();
  });

  function inMinutes(minutes: number): string {
    return new Date(Date.now() + minutes * 60_000).toISOString();
  }

  /** Renders the screen and answers its entry requests: the live invite (or 404) and factions. */
  async function render(current: Invite | null = null): Promise<ComponentFixture<PlayFriend>> {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    const restore = httpTesting.expectOne({ method: 'GET', url: '/api/invites/current' });
    if (current === null) {
      restore.flush(null, { status: 404, statusText: 'Not Found' });
    } else {
      restore.flush(current);
    }
    httpTesting.expectOne('/api/factions').flush(FACTIONS);
    await fixture.whenStable();
    return fixture;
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

  /** A faction tile by its accessible name ("Utwórz zaproszenie jako …"). */
  function tile(element: HTMLElement, name: string): HTMLButtonElement {
    const found = tiles(element).find((candidate) => candidate.getAttribute('aria-label') === name);
    expect(found, `tile "${name}"`).toBeDefined();
    return found!;
  }

  function notice(element: HTMLElement): Element | null {
    return element.querySelector('app-notice');
  }

  it('has its own header with the Menu link, the eyebrow, the heading and the language switch', async () => {
    const element = (await render()).nativeElement as HTMLElement;

    const header = element.querySelector('header')!;
    expect(header.querySelector('app-language-switch [role="group"]')).not.toBeNull();
    const back = header.querySelector('a');
    expect(back?.getAttribute('href')).toBe('/');
    expect(back?.classList).toContain('btn');
    expect(text(back)).toBe('Menu');
    expect(text(header.querySelector('.faction-screen-eyebrow'))).toBe('Gra ze znajomym');
    expect(text(header.querySelector('h1'))).toBe('Wybierz frakcję');
    expect(element.querySelectorAll('a')).toHaveLength(1);
    expect(text(element.querySelector('footer'))).toContain('Kliknij frakcję');
  });

  it('shows a tile per faction in a labelled nav, with no radio picker and no create button', async () => {
    const element = (await render()).nativeElement as HTMLElement;

    expect(element.querySelector('nav')?.getAttribute('aria-label')).toBe(
      'Wybierz frakcję, aby utworzyć zaproszenie',
    );
    expect(tiles(element).map((candidate) => candidate.getAttribute('aria-label'))).toEqual([
      'Utwórz zaproszenie jako Developerzy',
      'Utwórz zaproszenie jako Testerzy',
    ]);
    expect(text(tile(element, 'Utwórz zaproszenie jako Testerzy').querySelector('.play'))).toBe(
      'Zaproś',
    );
    expect(element.querySelector('input[type="radio"], app-faction-picker')).toBeNull();
    expect(element.querySelectorAll('button:not(.faction-tile):not([aria-pressed])')).toHaveLength(
      0,
    );
  });

  it('shows a loading status until the factions arrive', async () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/invites/current' })
      .flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(text(element.querySelector('.loading[role="status"]'))).toBe('Wczytywanie frakcji…');
    expect(element.querySelector('nav')).toBeNull();

    httpTesting.expectOne('/api/factions').flush(FACTIONS);
    await fixture.whenStable();

    expect(element.querySelector('.loading')).toBeNull();
    expect(tiles(element)).toHaveLength(2);
  });

  it('creates the invite with the clicked faction and shows its code, link, copy and cancel', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    tile(element, 'Utwórz zaproszenie jako Testerzy').click();
    flushDecks();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites' });
    expect(request.request.body).toEqual({ deckId: 'deck-tst' });
    request.flush(
      { code: 'ABC234', expiresAt: inMinutes(15), factionId: 'testers', deckName: 'Moja talia' },
      { status: 201, statusText: 'Created' },
    );
    await fixture.whenStable();

    const panel = element.querySelector('.invite')!;
    expect(text(panel.querySelector('.faction'))).toBe('Twoja frakcja: Testerzy');
    expect(panel.querySelector('.faction')?.getAttribute('data-faction')).toBe('testers');
    expect(text(panel.querySelector('.code'))).toBe('ABC234');
    const link = panel.querySelector<HTMLInputElement>('.link input')!;
    expect(link.value).toBe(`${location.origin}/join/ABC234`);
    expect(link.readOnly).toBe(true);
    const cancel = panel.querySelector<HTMLButtonElement>('button.cancel')!;
    expect(cancel.classList).toContain('btn-secondary');
    expect(text(cancel)).toBe('Anuluj zaproszenie');
    expect(text(panel.querySelector('.waiting[role="status"]'))).toBe(
      'Czekamy, aż znajomy dołączy…',
    );
    expect(text(panel.querySelector('.valid-until'))).toContain('Zaproszenie ważne do');
    expect(text(element.querySelector('h1'))).toBe('Zaproś znajomego');
    expect(element.querySelector('nav')).toBeNull();
  });

  it('offers a primary copy button that copies the link and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      const fixture = await render({
        code: 'XYZ789',
        expiresAt: inMinutes(10),
        factionId: 'developers',
        deckName: 'Moja talia',
      });
      const element = fixture.nativeElement as HTMLElement;

      const copy = element.querySelector<HTMLButtonElement>('.invite button.copy')!;
      expect(copy.classList).toContain('btn-primary');
      expect(text(copy)).toBe('Kopiuj link');
      copy.click();
      await fixture.whenStable();

      expect(writeText).toHaveBeenCalledWith(`${location.origin}/join/XYZ789`);
      expect(text(element.querySelector('.copied[role="status"]'))).toBe('Skopiowano link.');
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it('disables every tile and labels the clicked one while the invite is being created', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    tile(element, 'Utwórz zaproszenie jako Developerzy').click();
    await fixture.whenStable();

    expect(tiles(element).every((candidate) => candidate.disabled)).toBe(true);
    expect(text(tile(element, 'Utwórz zaproszenie jako Developerzy').querySelector('.play'))).toBe(
      'Tworzenie…',
    );
    expect(text(tile(element, 'Utwórz zaproszenie jako Testerzy').querySelector('.play'))).toBe(
      'Zaproś',
    );
    // A second click on a disabled tile sends nothing (verify() fails on a second POST).
    tile(element, 'Utwórz zaproszenie jako Testerzy').click();

    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush(
        {
          code: 'ABC234',
          expiresAt: inMinutes(15),
          factionId: 'developers',
          deckName: 'Moja talia',
        },
        { status: 201, statusText: 'Created' },
      );
  });

  it('restores the live invite on reload, without the faction tiles', async () => {
    const element = (
      await render({
        code: 'XYZ789',
        expiresAt: inMinutes(10),
        factionId: 'developers',
        deckName: 'Moja talia',
      })
    ).nativeElement as HTMLElement;

    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(element.querySelector('nav')).toBeNull();
    expect(tiles(element)).toHaveLength(0);
    // The restored invite carries its faction: the panel names it in the faction's accent.
    const faction = element.querySelector('.invite .faction');
    expect(text(faction)).toBe('Twoja frakcja: Developerzy');
    expect(faction?.getAttribute('data-faction')).toBe('developers');
  });

  it("names the restored invite's faction in the current language", async () => {
    const fixture = await render({
      code: 'XYZ789',
      expiresAt: inMinutes(10),
      factionId: 'testers',
      deckName: 'Moja talia',
    });
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    httpTesting.expectOne('/api/factions').flush(FACTIONS_EN);
    await fixture.whenStable();

    expect(text(element.querySelector('.invite .faction'))).toBe('Your faction: Testers');
  });

  it('shows a loading status, not the tiles, while the live invite is looked up', async () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    httpTesting.expectOne('/api/factions').flush(FACTIONS);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(tiles(element)).toHaveLength(0);
    expect(element.querySelector('.loading[role="status"]')).not.toBeNull();

    httpTesting
      .expectOne({ method: 'GET', url: '/api/invites/current' })
      .flush({
        code: 'XYZ789',
        expiresAt: inMinutes(10),
        factionId: 'developers',
        deckName: 'Moja talia',
      });
    await fixture.whenStable();
    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(tiles(element)).toHaveLength(0);
  });

  it('cancels the invite and returns to the lobby with a message', async () => {
    const fixture = await render({
      code: 'XYZ789',
      expiresAt: inMinutes(10),
      factionId: 'developers',
      deckName: 'Moja talia',
    });
    const element = fixture.nativeElement as HTMLElement;

    element.querySelector<HTMLButtonElement>('button.cancel')!.click();
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/invites/XYZ789' })
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(navigate).toHaveBeenCalledWith(['/'], { queryParams: { invite: 'cancelled' } });
  });

  it('shows an alert and keeps waiting when cancelling fails', async () => {
    const fixture = await render({
      code: 'XYZ789',
      expiresAt: inMinutes(10),
      factionId: 'developers',
      deckName: 'Moja talia',
    });
    const element = fixture.nativeElement as HTMLElement;

    element.querySelector<HTMLButtonElement>('button.cancel')!.click();
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/invites/XYZ789' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('Nie udało się anulować zaproszenia — spróbuj ponownie.');
    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('returns to the lobby when the invite expires', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    await render({
      code: 'XYZ789',
      expiresAt: inMinutes(2),
      factionId: 'developers',
      deckName: 'Moja talia',
    });

    vi.advanceTimersByTime(2 * 60_000 - 1);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(navigate).toHaveBeenCalledWith(['/'], { queryParams: { invite: 'expired' } });
  });

  it('cancels an invite request still in flight when the player leaves, so no expiry timer starts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const fixture = await render();

    tile(fixture.nativeElement as HTMLElement, 'Utwórz zaproszenie jako Testerzy').click();
    flushDecks();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites' });
    fixture.destroy();

    expect(request.cancelled).toBe(true);
    vi.advanceTimersByTime(15 * 60_000);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('cancels the live-invite lookup when the player leaves before it answers', () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    const restore = httpTesting.expectOne({ method: 'GET', url: '/api/invites/current' });
    const factions = httpTesting.expectOne('/api/factions');
    fixture.destroy();

    expect(restore.cancelled).toBe(true);
    expect(factions.cancelled).toBe(true);
  });

  it('opens the table with the pushed match once the friend joins', async () => {
    await render({
      code: 'XYZ789',
      expiresAt: inMinutes(10),
      factionId: 'developers',
      deckName: 'Moja talia',
    });

    // A computer match or a finished one (e.g. the resync after the socket connects) is no join.
    transport.emit(view('COMPUTER', 'IN_PROGRESS'));
    transport.emit(view('PVP', 'FINISHED'));
    expect(navigateByUrl).not.toHaveBeenCalled();

    const joined = view('PVP', 'IN_PROGRESS');
    transport.emit(joined);

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
    expect(TestBed.inject(GameService).takeStartedMatch()).toBe(joined);
  });

  it('says so and re-enables the tiles when the host is already playing another player', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    tile(element, 'Utwórz zaproszenie jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush({ message: 'W trakcie partii' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('Grasz już partię z innym graczem.');
    expect(element.querySelector('.code')).toBeNull();
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
  });

  it('shows a notice and creates no invite without a valid deck of the faction', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    tile(element, 'Utwórz zaproszenie jako Testerzy').click();
    flushDecks(DECKS.filter((deck) => deck.id !== 'deck-tst'));
    await fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe(
      'Nie masz poprawnej talii tej frakcji — utwórz ją lub popraw w „Moje talie”.',
    );
    expect(element.querySelector('.code')).toBeNull();
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
  });

  it('shows the no-deck notice, not the busy one, when the server refuses the deck as invalid', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    tile(element, 'Utwórz zaproszenie jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush(
        { code: 'DECK_INVALID', message: 'Talia nie spełnia już zasad gry', problems: [] },
        { status: 409, statusText: 'Conflict' },
      );
    await fixture.whenStable();

    expect(text(notice(element))).toContain('Nie masz poprawnej talii tej frakcji');
  });

  it('shows an alert and re-enables the tiles when creating fails otherwise', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    tile(element, 'Utwórz zaproszenie jako Developerzy').click();
    flushDecks();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(notice(element)?.classList).toContain('danger');
    expect(text(notice(element))).toBe('Nie udało się utworzyć zaproszenia — spróbuj ponownie.');
    expect(tiles(element)).toHaveLength(2);
    expect(tiles(element).every((candidate) => !candidate.disabled)).toBe(true);
    expect(text(tile(element, 'Utwórz zaproszenie jako Developerzy').querySelector('.play'))).toBe(
      'Zaproś',
    );
  });

  it('shows an alert when the factions fail to load', async () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/invites/current' })
      .flush(null, { status: 404, statusText: 'Not Found' });
    httpTesting
      .expectOne('/api/factions')
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('Nie udało się wczytać frakcji — odśwież stronę.');
    expect(element.querySelector('.loading')).toBeNull();
    expect(tiles(element)).toHaveLength(0);
  });

  it('refetches the factions on a language change, cancelling a request still in flight', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    const language = TestBed.inject(LanguageService);

    language.setLanguage('en');
    await fixture.whenStable();
    language.setLanguage('pl');
    await fixture.whenStable();
    language.setLanguage('en');
    await fixture.whenStable();

    const requests = httpTesting.match('/api/factions');
    expect(requests.map((request) => request.cancelled)).toEqual([true, true, false]);
    requests[2].flush(FACTIONS_EN);
    await fixture.whenStable();

    expect(tile(element, 'Invite a friend as Testers')).toBeDefined();
    expect(element.textContent).not.toContain('Testerzy');
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const element = (
      await render({
        code: 'XYZ789',
        expiresAt: inMinutes(10),
        factionId: 'developers',
        deckName: 'Moja talia',
      })
    ).nativeElement as HTMLElement;

    expect(text(element.querySelector('.faction-screen-eyebrow'))).toBe('Play a friend');
    expect(text(element.querySelector('h1'))).toBe('Invite your friend');
    expect(text(element.querySelector('.waiting'))).toBe('Waiting for your friend to join…');
    expect(text(element.querySelector('button.cancel'))).toBe('Cancel invite');
    expect(text(element.querySelector('.valid-until'))).toContain('The invite is valid until');
  });
});
