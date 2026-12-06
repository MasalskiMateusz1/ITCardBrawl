import type { Page } from '@playwright/test';
import type { Player } from '../src/app/auth.service';
import { signedInPlayer } from './mock-match';

/**
 * What a mocked request answers: a JSON body (200), an HTTP error status, or `'pending'` — the
 * request never answers, so the screen stays in its loading state.
 */
export type MockAnswer<T> = T | { status: number } | 'pending';

/**
 * Routes `url` (a glob) to `answer`, for `method` only; other methods fall through to earlier
 * routes. A route registered later wins over an earlier one.
 */
export async function mockApi<T>(
  page: Page,
  url: string,
  answer: MockAnswer<T>,
  method = 'GET',
): Promise<void> {
  await page.route(url, async (route) => {
    if (route.request().method() !== method) {
      await route.fallback();
    } else if (answer === 'pending') {
      // Never answered: the page keeps waiting for as long as the test runs.
    } else if (typeof answer === 'object' && answer !== null && 'status' in answer) {
      await route.fulfill({ status: answer.status });
    } else {
      await route.fulfill({ json: answer });
    }
  });
}

/** The SPA's "tutorial done or skipped" flag (src/app/tutorial/tutorial-progress.ts). */
const TUTORIAL_STORAGE_KEY = 'itcardbrawl.tutorial';

export interface MockSignedInOptions {
  /**
   * Stores the tutorial flag before the page loads, so the lobby shows its menu without the
   * first-time tutorial prompt; `true` by default. `false` leaves the storage empty: the prompt opens.
   */
  tutorialDone?: boolean;
}

/**
 * Signs the page in for the screens outside the board: `/api/me` answers `player`, and the lobby's
 * "is there a match to resume?" check answers no. The match socket is refused, so no screen waits
 * on it.
 */
export async function mockSignedIn(
  page: Page,
  player: Player = signedInPlayer,
  { tutorialDone = true }: MockSignedInOptions = {},
): Promise<void> {
  if (tutorialDone) {
    await page.addInitScript((key) => localStorage.setItem(key, 'done'), TUTORIAL_STORAGE_KEY);
  }
  await mockApi(page, '**/api/me', player);
  await mockApi(page, '**/api/matches/current/active', false);
  await page.routeWebSocket('**/api/ws', (socket) => socket.close());
}

/** The sign-in screen's state: `/api/me` answers 401. */
export async function mockSignedOut(page: Page): Promise<void> {
  await mockApi(page, '**/api/me', { status: 401 });
}
