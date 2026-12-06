// Risk: screens-look-as-designed - sign-in, the lobby, the deck select (new match), My decks, the
// deck editor and the rules screen must keep the look approved against the design canvas (Login,
// Main, FactionSelect, Rules .dc.html) and show every state the artboards don't draw (loading,
// empty, error, disabled, hover, focus-visible), at both desktop viewports. The visual gate of
// ui-remaining-screens Phase 7 (cells in context/changes/ui-remaining-screens/state-matrix.md),
// extended by deck-builder Phase 5. Baselines are pinned on Linux chromium.
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  decks,
  decksWithInvalid,
  developersDeck,
  developersPool,
  factions,
  rules,
} from './fixtures/screens';
import { mockApi, mockSignedIn, mockSignedOut } from './mock-api';
import { signedInPlayer } from './mock-match';

/**
 * Waits until every image in the viewport has decoded (card art and the avatar come from the
 * build). Images below the fold stay unloaded (`loading="lazy"`) and are not in the screenshot.
 */
async function imagesLoaded(page: Page): Promise<void> {
  await expect(async () => {
    const pending = await page.locator('img').evaluateAll((all) =>
      all.filter((element) => {
        const img = element as HTMLImageElement;
        const box = img.getBoundingClientRect();
        const visible =
          box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
        return visible && !(img.complete && img.naturalWidth > 0);
      }),
    );
    expect(pending).toHaveLength(0);
  }).toPass();
}

/** Screenshots the viewport once the web fonts and the visible images are in. */
async function snap(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await imagesLoaded(page);
  await expect(page).toHaveScreenshot(name);
}

/** Presses Tab until `target` has keyboard focus, so it shows the :focus-visible ring. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(target).toBeFocused({ timeout: 50 });
  }).toPass({ intervals: [0] });
}

test.describe('sign-in', () => {
  test.beforeEach(async ({ page }) => {
    await mockSignedOut(page);
  });

  test('default', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await expect(page.locator('app-notice')).toHaveCount(0);
    await snap(page, 'sign-in.png');
  });

  test('login failed: a danger alert', async ({ page }) => {
    await page.goto('/sign-in?error');

    await expect(page.getByRole('alert')).toHaveText(/Logowanie nie powiodło się/);
    await snap(page, 'sign-in-login-failed.png');
  });

  test('server unavailable: a warning alert', async ({ page }) => {
    await page.goto('/sign-in?unavailable');

    await expect(page.getByRole('alert')).toHaveText(/Serwer gry niedostępny/);
    await snap(page, 'sign-in-server-unavailable.png');
  });

  test('logged out: an info status', async ({ page }) => {
    await page.goto('/sign-in?logout');

    await expect(page.getByRole('status')).toHaveText(/Wylogowano\./);
    await snap(page, 'sign-in-logged-out.png');
  });
});

test.describe('lobby', () => {
  test('default with an avatar', async ({ page }) => {
    // Any image from the build stands in for the provider's avatar.
    await mockSignedIn(page, { ...signedInPlayer, avatarUrl: '/media/cards/neu-rubber-duck.webp' });
    await page.goto('/');
    await expect(page.locator('img.avatar')).toBeVisible();

    await snap(page, 'lobby.png');
  });

  test('no avatar: the name initial', async ({ page }) => {
    await mockSignedIn(page);
    await page.goto('/');
    await expect(page.locator('.avatar.initial')).toHaveText('G');

    await snap(page, 'lobby-no-avatar.png');
  });

  test('tutorial done or skipped: the menu entry, no prompt', async ({ page }) => {
    await mockSignedIn(page);
    await page.goto('/');

    await expect(page.getByRole('button', { name: 'Samouczek' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // The menu with its tutorial entry is pinned by lobby.png and lobby-no-avatar.png.
  });

  test('first visit: the tutorial prompt over the lobby', async ({ page }) => {
    await mockSignedIn(page, signedInPlayer, { tutorialDone: false });
    await page.goto('/');

    const prompt = page.getByRole('dialog', { name: 'Pierwszy raz? Pokażę Ci, jak grać' });
    await expect(prompt).toBeVisible();
    // The modal takes focus: its first button.
    await expect(prompt.getByRole('button', { name: 'Zagraj w samouczek' })).toBeFocused();
    await expect(prompt.getByRole('button', { name: 'Pomiń' })).toBeVisible();

    await snap(page, 'lobby-tutorial-prompt.png');
  });

  test('logout error: a danger alert, the button enabled again', async ({ page }) => {
    await mockSignedIn(page);
    await mockApi(page, '**/api/logout', { status: 500 }, 'POST');
    await page.goto('/');

    const logout = page.getByRole('button', { name: 'Wyloguj' });
    await logout.click();
    await expect(page.getByRole('alert')).toHaveText(/Nie udało się wylogować/);
    await expect(logout).toBeEnabled();
    // Off the button, so the shot shows its resting look.
    await page.mouse.move(0, 0);

    await snap(page, 'lobby-logout-error.png');
  });
});

test.describe('new match', () => {
  test.beforeEach(async ({ page }) => {
    await mockSignedIn(page);
  });

  const deck = (page: Page, name: string) => page.getByRole('button', { name: `Graj: ${name}` });

  test('default: the player decks to play with', async ({ page }) => {
    await mockApi(page, '**/api/decks', decks);
    await page.goto('/new-match');
    await expect(deck(page, 'Testerzy')).toBeEnabled();

    await snap(page, 'new-match.png');
  });

  test('loading: a status line in place of the list', async ({ page }) => {
    await mockApi(page, '**/api/decks', 'pending');
    await page.goto('/new-match');

    await expect(page.getByRole('status')).toHaveText('Wczytywanie talii…');
    await expect(page.getByRole('list')).toHaveCount(0);
    await snap(page, 'new-match-loading.png');
  });

  test('load error: a danger alert and no list', async ({ page }) => {
    await mockApi(page, '**/api/decks', { status: 500 });
    await page.goto('/new-match');

    await expect(page.getByRole('alert')).toHaveText(/Nie udało się wczytać talii/);
    await expect(page.getByRole('list')).toHaveCount(0);
    await snap(page, 'new-match-load-error.png');
  });

  test('busy: every deck disabled, the picked one labelled', async ({ page }) => {
    await mockApi(page, '**/api/decks', decks);
    await mockApi(page, '**/api/matches', 'pending', 'POST');
    await page.goto('/new-match');

    await deck(page, 'Developerzy').click();
    const busy = page.getByRole('button', { name: 'Rozpoczynanie…: Developerzy' });
    await expect(busy).toBeDisabled();
    await expect(deck(page, 'Testerzy')).toBeDisabled();
    // The pointer off the list, so no row shows its hover.
    await page.mouse.move(0, 0);

    await snap(page, 'new-match-busy.png');
  });

  test('invalid deck: disabled with its hint', async ({ page }) => {
    await mockApi(page, '**/api/decks', decksWithInvalid);
    await page.goto('/new-match');

    await expect(deck(page, 'Stara talia')).toBeDisabled();
    await expect(page.getByText('Nie spełnia zasad — popraw ją w „Moje talie”.')).toBeVisible();
    await snap(page, 'new-match-invalid-deck.png');
  });
});

test.describe('my decks', () => {
  test.beforeEach(async ({ page }) => {
    await mockSignedIn(page);
  });

  test('default: the deck rows with their faction and count', async ({ page }) => {
    await mockApi(page, '**/api/decks', decks);
    await page.goto('/decks');
    await expect(page.getByRole('list', { name: 'Twoje talie' })).toBeVisible();

    await snap(page, 'decks.png');
  });

  test('new deck: a mini tile per faction', async ({ page }) => {
    await mockApi(page, '**/api/decks', decks);
    await mockApi(page, '**/api/factions', factions);
    await page.goto('/decks');
    await page.getByRole('button', { name: 'Nowa talia' }).click();
    await expect(page.getByRole('button', { name: 'Złóż talię: Testerzy' })).toBeVisible();

    await snap(page, 'decks-new.png');
  });

  test('invalid deck: the warning on its row', async ({ page }) => {
    await mockApi(page, '**/api/decks', decksWithInvalid);
    await page.goto('/decks');

    await expect(page.getByRole('alert')).toHaveText(/Ta talia nie spełnia już zasad/);
    await snap(page, 'decks-invalid.png');
  });

  test('load error: a danger alert and no list', async ({ page }) => {
    await mockApi(page, '**/api/decks', { status: 500 });
    await page.goto('/decks');

    await expect(page.getByRole('alert')).toHaveText(/Nie udało się wczytać talii/);
    await expect(page.getByRole('list')).toHaveCount(0);
    await snap(page, 'decks-load-error.png');
  });
});

test.describe('deck editor', () => {
  test.beforeEach(async ({ page }) => {
    await mockSignedIn(page);
    await mockApi(page, '**/api/decks/pool*', developersPool);
  });

  test('default: a new deck, the pool and the empty deck column', async ({ page }) => {
    await page.goto('/decks/new?faction=developers');

    await expect(page.getByRole('heading', { name: 'Nowa talia', level: 1 })).toBeVisible();
    await expect(page.getByText('0/30', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zapisz talię' })).toBeDisabled();
    await snap(page, 'deck-editor.png');
  });

  test('full: an opened deck at 30/30, Save enabled, the pool at its limits', async ({ page }) => {
    await mockApi(page, '**/api/decks/deck-dev', developersDeck);
    await page.goto('/decks/deck-dev');

    await expect(page.getByText('30/30', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Zapisz talię' })).toBeEnabled();
    await snap(page, 'deck-editor-full.png');
  });

  test('save error: the server refuses the name', async ({ page }) => {
    await mockApi(page, '**/api/decks/deck-dev', developersDeck);
    await page.route('**/api/decks/deck-dev', async (route) => {
      if (route.request().method() !== 'PUT') {
        await route.fallback();
      } else {
        await route.fulfill({
          status: 409,
          json: { code: 'DECK_NAME_TAKEN', message: 'Masz już talię o tej nazwie', problems: [] },
        });
      }
    });
    await page.goto('/decks/deck-dev');

    const save = page.getByRole('button', { name: 'Zapisz talię' });
    await save.click();
    await expect(page.getByRole('alert')).toHaveText(/Masz już talię o tej nazwie\./);
    await expect(save).toBeEnabled();
    // Off the button, so the shot shows its resting look.
    await page.mouse.move(0, 0);

    await snap(page, 'deck-editor-save-error.png');
  });
});

test.describe('rules', () => {
  test.beforeEach(async ({ page }) => {
    await mockSignedIn(page);
  });

  test('default: the rules, the example card and the keywords', async ({ page }) => {
    await mockApi(page, '**/api/rules', rules);
    await page.goto('/rules');

    await expect(page.getByRole('heading', { name: 'Zasady gry', level: 1 })).toBeVisible();
    // The numbered badges are measured from the rendered card.
    await expect(page.locator('.marker').first()).toBeVisible();
    await snap(page, 'rules.png');
  });

  test('loading: a status line', async ({ page }) => {
    await mockApi(page, '**/api/rules', 'pending');
    await page.goto('/rules');

    await expect(page.getByRole('status')).toHaveText('Wczytywanie zasad…');
    await snap(page, 'rules-loading.png');
  });

  test('load error: a danger alert', async ({ page }) => {
    await mockApi(page, '**/api/rules', { status: 500 });
    await page.goto('/rules');

    await expect(page.getByRole('alert')).toHaveText(/Nie udało się wczytać zasad/);
    await snap(page, 'rules-load-error.png');
  });
});
