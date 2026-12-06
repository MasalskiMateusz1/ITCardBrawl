import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../../i18n/language.service';
import { Rematch } from './rematch';

describe('Rematch', () => {
  beforeEach(() => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    TestBed.configureTestingModule({
      imports: [Rematch],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  it('goes back to the lobby even when withdrawing the live offer fails', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Rematch);
    fixture.componentRef.setInput('match', {
      matchId: 'old',
      mode: 'PVP',
      rematch: {
        state: 'OFFERED',
        byMe: true,
        reason: null,
        factionId: 'testers',
        deckName: 'Testerzy',
      },
    });
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const leave = Array.from(root.querySelectorAll('button')).find(
      (button) => button.textContent.trim() === 'Wróć do lobby',
    )!;
    leave.click();
    expect(navigate).not.toHaveBeenCalled();
    const request = TestBed.inject(HttpTestingController).expectOne(
      '/api/matches/old/rematch?leaving=true',
    );
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 404, statusText: 'Not Found' });
    expect(navigate).toHaveBeenCalledWith('/');
  });

  /** A finished PvP match with Ada's pending offer: the pick opens at once, to accept. */
  async function renderIncoming() {
    const fixture = TestBed.createComponent(Rematch);
    fixture.componentRef.setInput('match', {
      matchId: 'old',
      mode: 'PVP',
      opponent: {
        profile: { displayName: 'Ada' },
        faction: { id: 'developers', name: 'Developerzy' },
      },
      rematch: {
        state: 'OFFERED',
        byMe: false,
        reason: null,
        factionId: 'developers',
        deckName: 'Developerzy',
      },
    });
    await fixture.whenStable();
    return fixture;
  }

  const DECKS = [
    { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
    { id: 'deck-tst', name: 'Stara', factionId: 'testers', cardCount: 30, valid: false },
  ];

  it('lists the decks to accept with and sends the picked one', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = await renderIncoming();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent.replace(/\s+/g, ' ')).toContain('Ada chce rewanżu · Developerzy');
    expect(root.querySelector('.loading[role="status"]')?.textContent).toContain(
      'Wczytywanie talii…',
    );

    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();
    const decks = Array.from(root.querySelectorAll<HTMLButtonElement>('app-deck-list button'));
    expect(decks.map((deck) => deck.getAttribute('aria-label'))).toEqual([
      'Przyjmij: Developerzy',
      'Przyjmij: Stara',
    ]);
    expect(decks[1].disabled).toBe(true);
    expect(root.querySelector('app-deck-list a')?.getAttribute('href')).toBe('/decks');

    decks[0].click();
    await fixture.whenStable();
    expect(decks.every((deck) => deck.disabled)).toBe(true);
    expect(decks[0].textContent).toContain('Wysyłanie…');
    const request = httpTesting.expectOne('/api/matches/old/rematch/accept');
    expect(request.request.body).toEqual({ deckId: 'deck-dev' });
    request.flush({ matchId: 'new' });
  });

  it('names the offering faction in the new language without fetching the decks again', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = await renderIncoming();
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent.replace(/\s+/g, ' ')).toContain('Ada wants a rematch · Developers');
    // verify() in afterEach fails on a second GET /api/decks.
  });

  it('says so when the server refuses the picked deck', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = await renderIncoming();
    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    root.querySelector<HTMLButtonElement>('app-deck-list button')!.click();
    httpTesting
      .expectOne('/api/matches/old/rematch/accept')
      .flush(
        { code: 'DECK_INVALID', message: 'Talia nie spełnia już zasad gry', problems: [] },
        { status: 409, statusText: 'Conflict' },
      );
    // The list reloads quietly: the refused deck now comes back invalid.
    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks' })
      .flush(DECKS.map((summary) => ({ ...summary, valid: false })));
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Tej talii nie można już użyć',
    );
    expect(root.querySelector<HTMLButtonElement>('app-deck-list button')!.disabled).toBe(true);
  });

  it('offers a retry when the decks fail to load', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
    const fixture = await renderIncoming();
    httpTesting
      .expectOne({ method: 'GET', url: '/api/decks' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Nie udało się zmienić propozycji rewanżu',
    );
    Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent.trim() === 'Rewanż')!
      .click();
    await fixture.whenStable();

    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush(DECKS);
    await fixture.whenStable();
    expect(root.querySelectorAll('app-deck-list button')).toHaveLength(2);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
});
