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

  it('refetches the factions in the new language while the picker is open', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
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
    httpTesting
      .expectOne('/api/factions')
      .flush([
        { id: 'developers', name: 'Developerzy', description: '', keywords: [], showcase: [] },
      ]);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('Developerzy');

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();
    httpTesting
      .expectOne('/api/factions')
      .flush([
        { id: 'developers', name: 'Developers', description: '', keywords: [], showcase: [] },
      ]);
    await fixture.whenStable();

    expect(root.textContent).toContain('Developers');
    expect(root.textContent).not.toContain('Developerzy');
  });

  it('says so, and sends nothing, when the player has no valid deck of the chosen faction', async () => {
    const httpTesting = TestBed.inject(HttpTestingController);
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
    httpTesting
      .expectOne('/api/factions')
      .flush([{ id: 'testers', name: 'Testerzy', description: '', keywords: [], showcase: [] }]);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLInputElement>('app-faction-picker input')!.click();
    await fixture.whenStable();
    Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent.trim() === 'Przyjmij')!
      .click();

    httpTesting.expectOne({ method: 'GET', url: '/api/decks' }).flush([
      { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
      { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: false },
    ]);
    await fixture.whenStable();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'Nie masz poprawnej talii tej frakcji',
    );
  });
});
