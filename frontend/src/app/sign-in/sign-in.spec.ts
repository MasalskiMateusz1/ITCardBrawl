import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { LANGUAGE_STORAGE_KEY, LanguageService } from '../i18n/language.service';
import { SignIn } from './sign-in';

describe('SignIn', () => {
  let httpTesting: HttpTestingController;

  beforeEach(async () => {
    // Polish before LanguageService is created (jsdom reports navigator.language = en-US).
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'pl');
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'sign-in', component: SignIn }]),
      ],
    }).compileComponents();

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    localStorage.clear();
  });

  async function renderHarness(url: string): Promise<RouterTestingHarness> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url, SignIn);
    return harness;
  }

  async function render(url: string): Promise<HTMLElement> {
    return (await renderHarness(url)).routeNativeElement as HTMLElement;
  }

  it('links to both OAuth providers', async () => {
    const element = await render('/sign-in');

    const links = Array.from(element.querySelectorAll('a'));
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/oauth2/authorization/github',
      '/oauth2/authorization/google',
    ]);
    expect(links[0].textContent).toContain('Zaloguj przez GitHub');
    expect(links[1].textContent).toContain('Zaloguj przez Google');
  });

  it.each([
    ['?error', 'Logowanie nie powiodło się — spróbuj ponownie.', 'danger', 'alert'],
    ['?unavailable', 'Serwer gry niedostępny — spróbuj później.', 'warning', 'alert'],
    ['?logout', 'Wylogowano.', 'info', 'status'],
  ])('shows the %s message with its tint and role', async (query, text, kind, role) => {
    const element = await render(`/sign-in${query}`);

    const notice = element.querySelector('app-notice');
    expect(notice?.textContent).toContain(text);
    expect(notice?.classList).toContain(kind);
    expect(notice?.getAttribute('role')).toBe(role);
  });

  it('shows no notice without query params', async () => {
    const element = await render('/sign-in');

    expect(element.querySelector('app-notice')).toBeNull();
  });

  it('has one headline, the brand mark and a hidden decorative half', async () => {
    const element = await render('/sign-in');

    const headings = element.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toContain('Gra karciana dla ludzi z');
    expect(element.querySelector('app-brand-mark')?.classList).toContain('lg');
    expect(element.querySelector('app-language-switch')).not.toBeNull();
    const art = element.querySelector('.art');
    expect(art?.getAttribute('aria-hidden')).toBe('true');
    expect(art?.textContent).toContain('Developerzy');
    expect(art?.textContent).toContain('Testerzy');
  });

  it('renders in English when English is chosen', async () => {
    TestBed.inject(LanguageService).setLanguage('en');

    const element = await render('/sign-in?error');

    const links = Array.from(element.querySelectorAll('a'));
    expect(links[0].textContent).toContain('Sign in with GitHub');
    expect(links[1].textContent).toContain('Sign in with Google');
    expect(element.textContent).toContain('Sign-in failed — please try again.');
  });

  it('switches the texts and the message live when the language changes', async () => {
    const harness = await renderHarness('/sign-in?logout');
    const element = harness.routeNativeElement as HTMLElement;
    expect(element.textContent).toContain('Wylogowano.');

    TestBed.inject(LanguageService).setLanguage('en');
    await harness.fixture.whenStable();

    expect(element.textContent).toContain('Signed out.');
    expect(element.textContent).toContain('Sign in with GitHub');
    expect(element.textContent).not.toContain('Zaloguj przez GitHub');
  });
});
