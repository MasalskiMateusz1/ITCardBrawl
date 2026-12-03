import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { GameService } from '../game/game.service';
import { InviteDetails } from '../game/invite.service';
import { FactionSummary, MatchView } from '../game/match';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { JoinMatch } from './join-match';

const FACTIONS: FactionSummary[] = [
  { id: 'developers', name: 'Developerzy', description: 'Szybki kod', keywords: [], showcase: [] },
  { id: 'testers', name: 'Testerzy', description: 'Pewna jakość', keywords: [], showcase: [] },
];

const INVITE: InviteDetails = {
  hostName: 'Ada',
  hostAvatarUrl: 'https://example.com/ada.png',
  hostFactionId: 'testers',
  expiresAt: '2026-12-03T12:15:00Z',
};

/** Only the identity matters: the screen hands it to the table untouched. */
const JOINED = { matchId: 'pvp-1', mode: 'PVP', status: 'IN_PROGRESS' } as MatchView;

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

  /** Opens `/join/<code>` and answers the invite lookup (`invite`, or a status) and factions. */
  async function open(
    code: string,
    invite: InviteDetails | number = INVITE,
  ): Promise<{ harness: RouterTestingHarness; element: HTMLElement }> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/join/${code}`, JoinMatch);
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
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

  function text(element: Element | null): string {
    return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  }

  async function joinWith(
    harness: RouterTestingHarness,
    element: HTMLElement,
    factionId: string,
  ): Promise<void> {
    element.querySelector<HTMLInputElement>(`input[value="${factionId}"]`)!.click();
    await harness.fixture.whenStable();
    element.querySelector<HTMLButtonElement>('button.join')!.click();
  }

  it('has its own header with the brand, the language switch and a link back to the menu', async () => {
    const { element } = await open('ABC234');

    const header = element.querySelector('header')!;
    expect(header.querySelector('app-brand-mark')?.classList).toContain('md');
    expect(header.querySelector('app-language-switch')).not.toBeNull();
    const back = header.querySelector('a');
    expect(back?.getAttribute('href')).toBe('/');
    expect(back?.classList).toContain('btn');
    expect(text(back)).toBe('Wróć do lobby');
    expect(element.querySelectorAll('a')).toHaveLength(1);
  });

  it('shows who invites with their faction, and joins with the chosen faction', async () => {
    const { harness, element } = await open('ABC234');

    expect(text(element.querySelector('.invited-by'))).toBe('Zaprasza Cię: Ada');
    expect(text(element.querySelector('.host-faction'))).toBe('Frakcja zapraszającego: Testerzy');
    expect(element.querySelector('.host img')?.getAttribute('src')).toBe(
      'https://example.com/ada.png',
    );
    expect(element.querySelector<HTMLButtonElement>('button.join')!.disabled).toBe(true);

    await joinWith(harness, element, 'developers');
    const request = httpTesting.expectOne({ method: 'POST', url: '/api/invites/ABC234/join' });
    expect(request.request.body).toEqual({ factionId: 'developers' });
    request.flush(JOINED, { status: 201, statusText: 'Created' });

    expect(navigateByUrl).toHaveBeenCalledWith('/match');
    expect(TestBed.inject(GameService).takeStartedMatch()).toBe(JOINED);
  });

  it('says the invite is gone for an unknown or expired code, with no way to join', async () => {
    const { element } = await open('GONE22', 404);

    expect(text(element.querySelector('.message'))).toBe(
      'To zaproszenie wygasło albo nie istnieje.',
    );
    expect(element.querySelector('button.join')).toBeNull();
    expect(element.querySelector('app-faction-picker')).toBeNull();
  });

  it('says the invite expired when it runs out before joining', async () => {
    const { harness, element } = await open('ABC234');

    await joinWith(harness, element, 'developers');
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites/ABC234/join' })
      .flush({ message: 'Nie ma' }, { status: 404, statusText: 'Not Found' });
    await harness.fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe(
      'To zaproszenie wygasło albo nie istnieje.',
    );
    expect(element.querySelector('button.join')).toBeNull();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('tells the host they opened their own invite', async () => {
    const { harness, element } = await open('ABC234');

    await joinWith(harness, element, 'testers');
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites/ABC234/join' })
      .flush({ message: 'Własne' }, { status: 400, statusText: 'Bad Request' });
    await harness.fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe(
      'To Twoje zaproszenie — wyślij link znajomemu.',
    );
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('says so when either player is already in a match against another player', async () => {
    const { harness, element } = await open('ABC234');

    await joinWith(harness, element, 'testers');
    httpTesting
      .expectOne({ method: 'POST', url: '/api/invites/ABC234/join' })
      .flush({ message: 'W trakcie' }, { status: 409, statusText: 'Conflict' });
    await harness.fixture.whenStable();

    expect(text(element.querySelector('.message'))).toBe(
      'Ty albo zapraszający gracie już partię z innym graczem.',
    );
    // Not the code's fault: the player may try again.
    expect(element.querySelector('button.join')).not.toBeNull();
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const { element } = await open('GONE22', 404);

    expect(text(element.querySelector('h1'))).toBe('Join a match');
    expect(text(element.querySelector('.message'))).toBe(
      'This invite has expired or does not exist.',
    );
    expect(text(element.querySelector('a'))).toBe('Back to lobby');
  });

  it('names the host in English', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const { element } = await open('ABC234');

    expect(text(element.querySelector('.invited-by'))).toBe('Ada invites you');
    expect(text(element.querySelector('.host-faction'))).toBe('Their faction: Testerzy');
  });
});
