import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService, Player } from '../auth.service';
import { FakeMatchTransport } from '../game/fake-match-transport';
import { MatchTransport } from '../game/match-transport';
import { RULES } from '../game/rules';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { Lobby } from './lobby';

describe('Lobby', () => {
  let httpTesting: HttpTestingController;
  let transport: FakeMatchTransport;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    transport = new FakeMatchTransport();
    await TestBed.configureTestingModule({
      imports: [Lobby],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatchTransport, useValue: transport },
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  function signIn(player: Player): void {
    TestBed.inject(AuthService).loadMe().subscribe();
    httpTesting.expectOne('/api/me').flush(player);
  }

  async function render(active = false): Promise<ComponentFixture<Lobby>> {
    const fixture = TestBed.createComponent(Lobby);
    httpTesting.expectOne('/api/matches/current/active').flush(active);
    await fixture.whenStable();
    return fixture;
  }

  it.each([true, false])('offers to resume only an active match (active=%s)', async (active) => {
    const element = (await render(active)).nativeElement as HTMLElement;
    const link = element.querySelector('a[href="/match"]');
    expect(link?.textContent?.trim() ?? null).toBe(active ? 'Wróć do partii' : null);
  });

  function clickLogout(fixture: ComponentFixture<Lobby>): void {
    const element = fixture.nativeElement as HTMLElement;
    const button = Array.from(element.querySelectorAll('button')).find((candidate) =>
      candidate.textContent?.includes('Wyloguj'),
    );
    button?.click();
  }

  it('greets the player and shows the avatar', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: 'https://example.com/ada.png' });

    const element = (await render()).nativeElement as HTMLElement;

    expect(element.textContent).toContain('Witaj, Ada');
    expect(element.querySelector('img')?.getAttribute('src')).toBe('https://example.com/ada.png');
  });

  it('renders no avatar when avatarUrl is null', async () => {
    signIn({ provider: 'google', displayName: 'Grace', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    expect(element.textContent).toContain('Witaj, Grace');
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('.user .initial')?.textContent?.trim()).toBe('G');
  });

  it('shows the user chip with the name and the provider', async () => {
    signIn({ provider: 'google', displayName: 'Grace', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    const chip = element.querySelector('header .user');
    expect(chip?.getAttribute('role')).toBe('group');
    expect(chip?.getAttribute('aria-label')).toBe('Zalogowany gracz');
    expect(chip?.querySelector('.name')?.textContent?.trim()).toBe('Grace');
    expect(chip?.querySelector('.provider')?.textContent?.trim()).toBe('· Google');
  });

  it('has one headline and a subtitle with the rule numbers', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    const headings = element.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent?.trim()).toBe('Gotowy na kolejny sprint?');
    expect(element.querySelector('.subtitle')?.textContent?.trim()).toBe(
      `Z komputerem lub ze znajomym · ${RULES.maxHp} HP · gotowa talia ${RULES.deckSize} kart`,
    );
    expect(element.querySelector('nav')?.getAttribute('aria-label')).toBe('Menu główne');
  });

  it('logs out, clears the player and navigates to /sign-in?logout', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await render();

    clickLogout(fixture);
    httpTesting
      .expectOne({ method: 'POST', url: '/api/logout' })
      .flush(null, { status: 204, statusText: 'No Content' });

    expect(navigateByUrl).toHaveBeenCalledWith('/sign-in?logout');
    expect(TestBed.inject(AuthService).user()).toBeNull();
    expect(transport.disconnects).toBe(1);
  });

  it('shows an error and stays in the lobby when logout fails with 500', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await render();

    clickLogout(fixture);
    httpTesting
      .expectOne({ method: 'POST', url: '/api/logout' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();

    expect(navigateByUrl).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Nie udało się wylogować — spróbuj ponownie.',
    );
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('app-notice')?.getAttribute('role'),
    ).toBe('alert');
    expect(transport.disconnects).toBe(0);
  });

  it('disables the logout button while the request is in flight', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await render();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'button.logout',
    )!;

    clickLogout(fixture);
    await fixture.whenStable();
    expect(button.disabled).toBe(true);

    httpTesting
      .expectOne({ method: 'POST', url: '/api/logout' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    expect(button.disabled).toBe(false);
  });

  it('links to the new match screen', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    const link = Array.from(element.querySelectorAll('a')).find((candidate) =>
      candidate.textContent?.includes('Nowa partia'),
    );
    expect(link?.getAttribute('href')).toBe('/new-match');
    expect(link?.classList).toContain('btn-primary');
    expect(link?.getAttribute('data-faction')).toBe('testers');
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    expect(element.textContent).toContain('Welcome, Ada');
    expect(element.querySelector('a[href="/new-match"]')?.textContent).toContain('New match');
    expect(element.querySelector('button.logout')?.textContent).toContain('Sign out');
    expect(element.querySelector('.provider')?.textContent).toContain('GitHub');
    expect(element.querySelector('nav')?.getAttribute('aria-label')).toBe('Main menu');
  });

  it('switches the texts and a shown logout error live when the language changes', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = await render();
    const element = fixture.nativeElement as HTMLElement;

    clickLogout(fixture);
    httpTesting
      .expectOne({ method: 'POST', url: '/api/logout' })
      .flush('Server Error', { status: 500, statusText: 'Internal Server Error' });
    await fixture.whenStable();
    expect(element.textContent).toContain('Nie udało się wylogować — spróbuj ponownie.');

    TestBed.inject(LanguageService).setLanguage('en');
    await fixture.whenStable();

    expect(element.textContent).toContain('Welcome, Ada');
    expect(element.textContent).toContain('New match');
    expect(element.textContent).toContain('Could not sign out — please try again.');
    expect(element.textContent).not.toContain('Wyloguj');
  });

  it('links to the invite screen for a match against a friend', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    const link = Array.from(element.querySelectorAll('a')).find((candidate) =>
      candidate.textContent?.includes('Zagraj ze znajomym'),
    );
    expect(link?.getAttribute('href')).toBe('/play-friend');
  });

  it('links to the rules screen last in the menu', async () => {
    signIn({ provider: 'github', displayName: 'Ada', avatarUrl: null });

    const element = (await render()).nativeElement as HTMLElement;

    const links = Array.from(element.querySelectorAll('nav a'));
    const last = links[links.length - 1];
    expect(last?.textContent?.trim()).toBe('Zasady gry');
    expect(last?.getAttribute('href')).toBe('/rules');
  });

  describe('after the invite screen sent the host back', () => {
    async function open(url: string): Promise<HTMLElement> {
      TestBed.inject(Router).resetConfig([{ path: '', component: Lobby }]);
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(url, Lobby);
      httpTesting.expectOne('/api/matches/current/active').flush(false);
      return harness.routeNativeElement as HTMLElement;
    }

    it('says the invite expired', async () => {
      const element = await open('/?invite=expired');

      expect(element.querySelector('.notice')?.textContent).toContain('Zaproszenie wygasło.');
      expect(element.querySelector('.notice')?.getAttribute('role')).toBe('status');
    });

    it('says the invite was cancelled, in English too', async () => {
      TestBed.inject(LanguageService).setLanguage('en');

      const element = await open('/?invite=cancelled');

      expect(element.querySelector('.notice')?.textContent).toContain('Invite cancelled.');
    });

    it('shows no notice for another value', async () => {
      expect((await open('/?invite=other')).querySelector('.notice')).toBeNull();
    });
  });
});
