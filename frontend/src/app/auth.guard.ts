import { HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';

/** Where a signed-out player was going (e.g. `/join/<code>`), kept across the OAuth round trip. */
export const RETURN_URL_STORAGE_KEY = 'itcardbrawl.returnUrl';

/**
 * Lets signed-in players through. A signed-out one goes to sign-in, and the URL they were opening is
 * remembered; OAuth always lands on `/` afterwards, so the first guarded navigation to `/` takes
 * them there instead.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const url: string | undefined = state?.url;

  return authService.loadMe().pipe(
    map(() => {
      const returnUrl = url === '/' ? takeReturnUrl() : null;
      return returnUrl === null ? true : router.parseUrl(returnUrl);
    }),
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        rememberReturnUrl(url);
        return of(router.parseUrl('/sign-in'));
      }
      return of(router.parseUrl('/sign-in?unavailable'));
    }),
  );
};

/**
 * A path inside this app: it starts with one `/` (not `//` or `/\`, which browsers read as another
 * host) and has no scheme or control characters.
 */
export function isAppPath(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    url.startsWith('/') &&
    !url.startsWith('//') &&
    !url.startsWith('/\\') &&
    !/[\u0000-\u001f\u007f]/.test(url)
  );
}

function rememberReturnUrl(url: string | undefined): void {
  if (!isAppPath(url) || url === '/' || url.startsWith('/sign-in')) {
    return;
  }
  try {
    sessionStorage.setItem(RETURN_URL_STORAGE_KEY, url);
  } catch {
    // Storage unavailable (e.g. privacy mode): the player lands in the lobby after signing in.
  }
}

/** The remembered URL, once: it is removed whether or not it is used. */
function takeReturnUrl(): string | null {
  try {
    const url = sessionStorage.getItem(RETURN_URL_STORAGE_KEY);
    sessionStorage.removeItem(RETURN_URL_STORAGE_KEY);
    return isAppPath(url) && url !== '/' ? url : null;
  } catch {
    return null;
  }
}
