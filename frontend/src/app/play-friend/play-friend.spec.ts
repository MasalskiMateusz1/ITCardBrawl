import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FakeMatchTransport } from '../game/fake-match-transport';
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

/** Only what the screen reads of a pushed view. */
function view(mode: MatchView['mode'], status: MatchView['status']): MatchView {
  return { matchId: 'pvp-1', mode, status } as MatchView;
}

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

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  async function chooseFaction(fixture: ComponentFixture<PlayFriend>, id: string): Promise<void> {
    const radio = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
      `input[value="${id}"]`,
    )!;
    radio.click();
    await fixture.whenStable();
  }

  function createButton(element: HTMLElement): HTMLButtonElement {
    return element.querySelector<HTMLButtonElement>('button.create')!;
  }

  it('has its own header with the brand, the language switch and a link back to the menu', async () => {
    const element = (await render()).nativeElement as HTMLElement;

    const header = element.querySelector('header')!;
    expect(header.querySelector('app-brand-mark')?.classList).toContain('md');
    expect(header.querySelector('app-language-switch')).not.toBeNull();
    const back = header.querySelector('a');
    expect(back?.getAttribute('href')).toBe('/');
    expect(back?.classList).toContain('btn');
    expect(text(back)).toBe('Wróć do lobby');
    expect(element.querySelectorAll('a')).toHaveLength(1);
  });

  it('creates an invite with the chosen faction and shows its code and link', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    expect(text(element.querySelector('legend'))).toBe('Wybierz frakcję');
    expect(createButton(element).disabled).toBe(true);

    await chooseFaction(fixture, 'testers');
    createButton(element).click();
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites' });
    expect(request.request.body).toEqual({ factionId: 'testers' });
    request.flush(
      { code: 'ABC234', expiresAt: inMinutes(15) },
      { status: 201, statusText: 'Created' },
    );
    await fixture.whenStable();

    expect(text(element.querySelector('.code'))).toBe('ABC234');
    expect(element.querySelector<HTMLInputElement>('.link input')?.value).toBe(
      `${location.origin}/join/ABC234`,
    );
    expect(text(element.querySelector('.waiting'))).toBe('Czekamy, aż znajomy dołączy…');
    expect(text(element.querySelector('.valid-until'))).toContain('Zaproszenie ważne do');
    expect(element.querySelector('app-faction-picker')).toBeNull();
  });

  it('restores the live invite on reload, without the faction choice', async () => {
    const element = (await render({ code: 'XYZ789', expiresAt: inMinutes(10) }))
      .nativeElement as HTMLElement;

    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(element.querySelector('app-faction-picker')).toBeNull();
    expect(createButton(element)).toBeNull();
  });

  it('cancels the invite and returns to the lobby with a message', async () => {
    const fixture = await render({ code: 'XYZ789', expiresAt: inMinutes(10) });
    const element = fixture.nativeElement as HTMLElement;

    element.querySelector<HTMLButtonElement>('button.cancel')!.click();
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/invites/XYZ789' })
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(navigate).toHaveBeenCalledWith(['/'], { queryParams: { invite: 'cancelled' } });
  });

  it('shows an error and keeps waiting when cancelling fails', async () => {
    const fixture = await render({ code: 'XYZ789', expiresAt: inMinutes(10) });
    const element = fixture.nativeElement as HTMLElement;

    element.querySelector<HTMLButtonElement>('button.cancel')!.click();
    httpTesting
      .expectOne({ method: 'DELETE', url: '/api/invites/XYZ789' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe(
      'Nie udało się anulować zaproszenia — spróbuj ponownie.',
    );
    expect(text(element.querySelector('.code'))).toBe('XYZ789');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('returns to the lobby when the invite expires', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    await render({ code: 'XYZ789', expiresAt: inMinutes(2) });

    vi.advanceTimersByTime(2 * 60_000 - 1);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(navigate).toHaveBeenCalledWith(['/'], { queryParams: { invite: 'expired' } });
  });

  it('opens the table with the pushed match once the friend joins', async () => {
    await render({ code: 'XYZ789', expiresAt: inMinutes(10) });

    // A computer match or a finished one (e.g. the resync after the socket connects) is no join.
    transport.emit(view('COMPUTER', 'IN_PROGRESS'));
    transport.emit(view('PVP', 'FINISHED'));
    expect(navigateByUrl).not.toHaveBeenCalled();

    const joined = view('PVP', 'IN_PROGRESS');
    transport.emit(joined);

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
    expect(TestBed.inject(GameService).takeStartedMatch()).toBe(joined);
  });

  it('says so when the host is already playing another player', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    await chooseFaction(fixture, 'developers');

    createButton(element).click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush({ message: 'W trakcie partii' }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe('Grasz już partię z innym graczem.');
    expect(element.querySelector('.code')).toBeNull();
  });

  it('shows a generic error when creating fails otherwise', async () => {
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;
    await chooseFaction(fixture, 'developers');

    createButton(element).click();
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe(
      'Nie udało się utworzyć zaproszenia — spróbuj ponownie.',
    );
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const element = (await render({ code: 'XYZ789', expiresAt: inMinutes(10) }))
      .nativeElement as HTMLElement;

    expect(text(element.querySelector('h1'))).toBe('Play a friend');
    expect(text(element.querySelector('.waiting'))).toBe('Waiting for your friend to join…');
    expect(text(element.querySelector('button.cancel'))).toBe('Cancel invite');
    expect(text(element.querySelector('.valid-until'))).toContain('The invite is valid until');
  });
});
