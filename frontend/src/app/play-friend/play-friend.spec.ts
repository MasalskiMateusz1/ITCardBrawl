import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FakeMatchTransport } from '../game/fake-match-transport';
import { DeckSummary } from '../game/deck';
import { GameService } from '../game/game.service';
import { Invite } from '../game/invite.service';
import { MatchView } from '../game/match';
import { MatchTransport } from '../game/match-transport';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { PlayFriend } from './play-friend';

/** Only what the screen reads of a pushed view. */
function view(mode: MatchView['mode'], status: MatchView['status']): MatchView {
  return { matchId: 'pvp-1', mode, status } as MatchView;
}

/** The player's decks: two valid ones and one the catalog broke. */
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

  /** Renders the screen and answers its entry requests: the live invite (or 404) and the decks. */
  async function render(current: Invite | null = null): Promise<ComponentFixture<PlayFriend>> {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    const restore = httpTesting.expectOne({ method: 'GET', url: '/api/invites/current' });
    if (current === null) {
      restore.flush(null, { status: 404, statusText: 'Not Found' });
    } else {
      restore.flush(current);
    }
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();
    return fixture;
  }

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  function decks(element: HTMLElement): HTMLButtonElement[] {
    return Array.from(element.querySelectorAll<HTMLButtonElement>('app-deck-list button.deck'));
  }

  /** A deck button by its accessible name ("Zaproś: …"). */
  function deck(element: HTMLElement, name: string): HTMLButtonElement {
    const found = decks(element).find((candidate) => candidate.getAttribute('aria-label') === name);
    expect(found, `deck "${name}"`).toBeDefined();
    return found!;
  }

  function notice(element: HTMLElement): Element | null {
    return element.querySelector('app-notice');
  }

  const INVITE: Invite = {
    code: 'XYZ789',
    expiresAt: '',
    factionId: 'developers',
    deckName: 'Moja talia',
  };

  function invite(minutes = 10, factionId = 'developers'): Invite {
    return { ...INVITE, expiresAt: inMinutes(minutes), factionId };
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
    expect(text(header.querySelector('h1'))).toBe('Wybierz talię');
    expect(text(element.querySelector('footer'))).toContain('Kliknij talię');
  });

  it('lists the player decks to invite with, and a link to manage them', async () => {
    const element = (await render()).nativeElement as HTMLElement;

    expect(decks(element).map((candidate) => candidate.getAttribute('aria-label'))).toEqual([
      'Zaproś: Developerzy',
      'Zaproś: Stara',
      'Zaproś: Testerzy',
    ]);
    expect(deck(element, 'Zaproś: Stara').disabled).toBe(true);
    expect(text(deck(element, 'Zaproś: Testerzy').querySelector('.pill'))).toBe('Zaproś');
    expect(element.querySelector('app-deck-list a')?.getAttribute('href')).toBe('/decks');
    expect(element.querySelector('.faction-tile, app-faction-picker')).toBeNull();
  });

  it('shows a loading status until the decks arrive', async () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/invites/current' })
      .flush(null, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(text(element.querySelector('.loading[role="status"]'))).toBe('Wczytywanie talii…');
    expect(element.querySelector('app-deck-list')).toBeNull();

    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();

    expect(element.querySelector('.loading')).toBeNull();
    expect(decks(element)).toHaveLength(3);
  });

  it('creates the invite with the picked deck and shows its deck, code, link, copy and cancel', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    deck(element, 'Zaproś: Testerzy').click();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites' });
    expect(request.request.body).toEqual({ deckId: 'deck-tst' });
    request.flush(
      { code: 'ABC234', expiresAt: inMinutes(15), factionId: 'testers', deckName: 'Testerzy' },
      { status: 201, statusText: 'Created' },
    );
    await fixture.whenStable();

    const panel = element.querySelector('.invite')!;
    expect(text(panel.querySelector('.invite-deck'))).toBe('Twoja talia: Testerzy · Testerzy');
    expect(panel.querySelector('.invite-deck')?.getAttribute('data-faction')).toBe('testers');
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
    expect(element.querySelector('app-deck-list')).toBeNull();
  });

  it('offers a primary copy button that copies the link and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      const fixture = await render(invite());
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

  it('disables every deck and labels the picked one while the invite is being created', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    deck(element, 'Zaproś: Developerzy').click();
    await fixture.whenStable();

    expect(decks(element).every((candidate) => candidate.disabled)).toBe(true);
    expect(text(deck(element, 'Tworzenie…: Developerzy').querySelector('.pill'))).toBe(
      'Tworzenie…',
    );
    // A second click on a disabled deck sends nothing (verify() fails on a second POST).
    deck(element, 'Zaproś: Testerzy').click();

    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush(
        { code: 'ABC234', expiresAt: inMinutes(15), factionId: 'developers', deckName: 'Dev' },
        { status: 201, statusText: 'Created' },
      );
  });

  it('restores the live invite on reload, without the deck list', async () => {
    const element = (await render(invite())).nativeElement as HTMLElement;

    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(element.querySelector('app-deck-list')).toBeNull();
    // The restored invite carries its deck: the panel names it with the faction in its accent.
    const restored = element.querySelector('.invite .invite-deck');
    expect(text(restored)).toBe('Twoja talia: Moja talia · Developerzy');
    expect(restored?.getAttribute('data-faction')).toBe('developers');
  });

  it("names the invite deck's faction in the current language", async () => {
    const fixture = await render(invite(10, 'testers'));
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(text(element.querySelector('.invite .invite-deck'))).toBe(
      'Your deck: Moja talia · Testers',
    );
  });

  it('shows a loading status, not the decks, while the live invite is looked up', async () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(decks(element)).toHaveLength(0);
    expect(element.querySelector('.loading[role="status"]')).not.toBeNull();

    httpTesting.expectOne({ method: 'GET', url: '/api/invites/current' }).flush(invite());
    await fixture.whenStable();
    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(decks(element)).toHaveLength(0);
  });

  it('cancels the invite and returns to the lobby with a message', async () => {
    const fixture = await render(invite());
    const element = fixture.nativeElement as HTMLElement;

    element.querySelector<HTMLButtonElement>('button.cancel')!.click();
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/invites/XYZ789' })
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(navigate).toHaveBeenCalledWith(['/'], { queryParams: { invite: 'cancelled' } });
  });

  it('shows an alert and keeps waiting when cancelling fails', async () => {
    const fixture = await render(invite());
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
    await render(invite(2));

    vi.advanceTimersByTime(2 * 60_000 - 1);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(navigate).toHaveBeenCalledWith(['/'], { queryParams: { invite: 'expired' } });
  });

  it('cancels an invite request still in flight when the player leaves, so no expiry timer starts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const fixture = await render();

    deck(fixture.nativeElement as HTMLElement, 'Zaproś: Testerzy').click();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites' });
    fixture.destroy();

    expect(request.cancelled).toBe(true);
    vi.advanceTimersByTime(15 * 60_000);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('cancels the entry requests when the player leaves before they answer', () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    const restore = httpTesting.expectOne({ method: 'GET', url: '/api/invites/current' });
    const deckList = httpTesting.expectOne({ method: 'GET', url: '/api/decks' });
    fixture.destroy();

    expect(restore.cancelled).toBe(true);
    expect(deckList.cancelled).toBe(true);
  });

  it('opens the table with the pushed match once the friend joins', async () => {
    await render(invite());

    // A computer match or a finished one (e.g. the resync after the socket connects) is no join.
    transport.emit(view('COMPUTER', 'IN_PROGRESS'));
    transport.emit(view('PVP', 'FINISHED'));
    expect(navigateByUrl).not.toHaveBeenCalled();

    const joined = view('PVP', 'IN_PROGRESS');
    transport.emit(joined);

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
    expect(TestBed.inject(GameService).takeStartedMatch()).toBe(joined);
  });

  it('says so and re-enables the decks when the host is already playing another player', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    deck(element, 'Zaproś: Developerzy').click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush({ message: 'W trakcie partii' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('Grasz już partię z innym graczem.');
    expect(element.querySelector('.code')).toBeNull();
    expect(deck(element, 'Zaproś: Developerzy').disabled).toBe(false);
  });

  it.each([
    ['DECK_INVALID', 409, 'Conflict'],
    ['DECK_NOT_FOUND', 404, 'Not Found'],
  ] as const)(
    'says the deck is unavailable, not that the host is busy, on %s',
    async (code, status, statusText) => {
      const fixture = await render();
      const element = fixture.nativeElement as HTMLElement;

      deck(element, 'Zaproś: Developerzy').click();
      httpTesting
        .expectOne({ method: 'POST', url: '/api/invites' })
        .flush({ code, message: 'Talia', problems: [] }, { status, statusText });
      // The list reloads quietly, without the refused deck.
      httpTesting
        .expectOne({ method: 'GET', url: '/api/decks' })
        .flush(DECKS.filter((summary) => summary.id !== 'deck-dev'));
      await fixture.whenStable();

      expect(text(notice(element))).toBe('Tej talii nie można już użyć — wybierz inną.');
      expect(element.querySelector('.code')).toBeNull();
      expect(decks(element).map((button) => button.getAttribute('aria-label'))).not.toContain(
        'Zaproś: Developerzy',
      );
    },
  );

  it('shows an alert and re-enables the decks when creating fails otherwise', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    deck(element, 'Zaproś: Developerzy').click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(notice(element)?.classList).toContain('danger');
    expect(text(notice(element))).toBe('Nie udało się utworzyć zaproszenia — spróbuj ponownie.');
    expect(decks(element)).toHaveLength(3);
    expect(text(deck(element, 'Zaproś: Developerzy').querySelector('.pill'))).toBe('Zaproś');
  });

  it('shows an alert, and no list, when the decks fail to load', async () => {
    const fixture = TestBed.createComponent(PlayFriend);
    fixture.detectChanges();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/invites/current' })
      .flush(null, { status: 404, statusText: 'Not Found' });
    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    expect(notice(element)?.getAttribute('role')).toBe('alert');
    expect(text(notice(element))).toBe('Nie udało się wczytać talii — odśwież stronę.');
    expect(element.querySelector('.loading')).toBeNull();
    expect(element.querySelector('app-deck-list')).toBeNull();
  });

  it('switches the language without fetching the decks again', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(text(element.querySelector('h1'))).toBe('Choose your deck');
    expect(deck(element, 'Invite: Testerzy')).toBeDefined();
    // verify() in afterEach fails on a second GET /api/decks.
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const element = (await render(invite())).nativeElement as HTMLElement;

    expect(text(element.querySelector('.faction-screen-eyebrow'))).toBe('Play a friend');
    expect(text(element.querySelector('h1'))).toBe('Invite your friend');
    expect(text(element.querySelector('.waiting'))).toBe('Waiting for your friend to join…');
    expect(text(element.querySelector('button.cancel'))).toBe('Cancel invite');
    expect(text(element.querySelector('.valid-until'))).toContain('The invite is valid until');
  });
});
