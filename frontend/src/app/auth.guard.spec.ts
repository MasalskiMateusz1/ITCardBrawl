import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  GuardResult,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { Observable } from 'rxjs';
import { RETURN_URL_STORAGE_KEY, authGuard, isAppPath } from './auth.guard';
import { AuthService, Player } from './auth.service';

describe('authGuard', () => {
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });

    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
    sessionStorage.clear();
  });

  function runGuard(url?: string): GuardResult[] {
    const results: GuardResult[] = [];
    const state = (url === undefined ? {} : { url }) as RouterStateSnapshot;
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, state),
    ) as Observable<GuardResult>;
    result.subscribe((value) => results.push(value));
    return results;
  }

  it('allows activation and stores the player when /api/me succeeds', () => {
    const player: Player = {
      provider: 'github',
      displayName: 'Ada',
      avatarUrl: 'https://example.com/ada.png',
    };

    const results = runGuard();
    httpTesting.expectOne('/api/me').flush(player);

    expect(results).toEqual([true]);
    expect(TestBed.inject(AuthService).user()).toEqual(player);
  });

  it('redirects to /sign-in when /api/me returns 401', () => {
    const results = runGuard();
    httpTesting.expectOne('/api/me').flush(null, { status: 401, statusText: 'Unauthorized' });

    expect(results.length).toBe(1);
    expect(results[0]).toBeInstanceOf(UrlTree);
    expect(results[0].toString()).toBe('/sign-in');
  });

  it('redirects to /sign-in?unavailable when /api/me returns 504', () => {
    const results = runGuard();
    httpTesting
      .expectOne('/api/me')
      .flush('Gateway Timeout', { status: 504, statusText: 'Gateway Timeout' });

    expect(results.length).toBe(1);
    const tree = results[0] as UrlTree;
    expect(tree).toBeInstanceOf(UrlTree);
    // Angular serializes a value-less query param as `?unavailable=`; SignIn checks presence only.
    expect(tree.root.children['primary'].segments.map((segment) => segment.path)).toEqual([
      'sign-in',
    ]);
    expect(tree.queryParamMap.has('unavailable')).toBe(true);
  });

  describe('return URL through sign-in', () => {
    const PLAYER: Player = { provider: 'github', displayName: 'Ada', avatarUrl: null };

    function signedOut(url: string): GuardResult[] {
      const results = runGuard(url);
      httpTesting.expectOne('/api/me').flush(null, { status: 401, statusText: 'Unauthorized' });
      return results;
    }

    function signedIn(url: string): GuardResult[] {
      const results = runGuard(url);
      httpTesting.expectOne('/api/me').flush(PLAYER);
      return results;
    }

    it('remembers the URL a signed-out player opened and takes them there after sign-in', () => {
      expect(signedOut('/join/ABC234')[0].toString()).toBe('/sign-in');
      expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBe('/join/ABC234');

      // OAuth lands on '/': the first guarded navigation there goes on to the remembered URL.
      const results = signedIn('/');
      expect(results[0]).toBeInstanceOf(UrlTree);
      expect(results[0].toString()).toBe('/join/ABC234');
      expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBeNull();

      // Used once: the next visit to the lobby stays there.
      expect(signedIn('/')).toEqual([true]);
    });

    it('keeps the URL for the navigation to the lobby only', () => {
      signedOut('/join/ABC234');

      expect(signedIn('/play-friend')).toEqual([true]);
      expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBe('/join/ABC234');
    });

    it('remembers nothing for the lobby itself or the 504 path', () => {
      signedOut('/');
      expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBeNull();

      runGuard('/join/ABC234');
      httpTesting.expectOne('/api/me').flush('Gateway Timeout', {
        status: 504,
        statusText: 'Gateway Timeout',
      });
      expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBeNull();
    });

    it('ignores a stored URL that leaves the app', () => {
      for (const url of [
        'https://evil.example/join/X',
        '//evil.example/join/X',
        '/\\evil.example',
        'javascript:alert(1)',
        'join/X',
      ]) {
        sessionStorage.setItem(RETURN_URL_STORAGE_KEY, url);

        expect(signedIn('/')).toEqual([true]);
        expect(sessionStorage.getItem(RETURN_URL_STORAGE_KEY)).toBeNull();
      }
    });

    it('accepts only paths inside the app', () => {
      expect(isAppPath('/join/ABC234')).toBe(true);
      expect(isAppPath('/match?x=1')).toBe(true);
      expect(isAppPath('https://evil.example')).toBe(false);
      expect(isAppPath('//evil.example')).toBe(false);
      expect(isAppPath('/\\evil.example')).toBe(false);
      expect(isAppPath('/join/\nX')).toBe(false);
      expect(isAppPath('')).toBe(false);
      expect(isAppPath(null)).toBe(false);
    });
  });
});
