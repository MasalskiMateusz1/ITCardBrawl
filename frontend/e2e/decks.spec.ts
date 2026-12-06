// Risk #7 (context/foundation/test-plan.md): a player plays a deck that is not the one they built.
// The SPA side of the deck-builder flow: My decks → a new deck in the editor → swap a card → start a
// match vs the computer with that deck (the POST carries its id) → delete it. The API is mocked by
// a stateful in-test deck store, so each screen reads what the previous one saved; ownership and the
// rules themselves are the backend's (DeckControllerTests, on real PostgreSQL).
import { expect, test, type Page, type Route } from '@playwright/test';
import type { DeckCardEntry, DeckDetails, DeckSummary } from '../src/app/game/deck';
import { midGame } from './fixtures/mid-game';
import { developersPool, developersStarter, factions } from './fixtures/screens';
import { mockMatch } from './mock-match';

/** The testers' starter (factions.json `decks.testers`): only its size matters here. */
const testersStarter: DeckCardEntry[] = [
  { cardId: 'tst-intern', copies: 2 },
  { cardId: 'tst-vague-bug-report', copies: 2 },
  { cardId: 'tst-manual', copies: 2 },
  { cardId: 'tst-edge-case', copies: 2 },
  { cardId: 'tst-regression', copies: 2 },
  { cardId: 'tst-automation', copies: 2 },
  { cardId: 'tst-flaky-test', copies: 2 },
  { cardId: 'tst-performance', copies: 2 },
  { cardId: 'tst-production-bug', copies: 2 },
  { cardId: 'tst-qa-lead', copies: 2 },
  ...developersStarter.filter((entry) => entry.cardId.startsWith('neu-')),
];

/**
 * The player's decks as the server keeps them: the two seeded starters first, a created deck
 * listed first (most recently changed first, as GET /api/decks orders them).
 */
class DeckStore {
  private decks: DeckDetails[] = [
    deck('deck-dev', 'Developerzy', 'developers', developersStarter),
    deck('deck-tst', 'Testerzy', 'testers', testersStarter),
  ];
  private created = 0;

  summaries(): DeckSummary[] {
    return this.decks.map(({ id, name, factionId, cards, valid }) => ({
      id,
      name,
      factionId,
      cardCount: cards.reduce((sum, entry) => sum + entry.copies, 0),
      valid,
    }));
  }

  find(id: string): DeckDetails | undefined {
    return this.decks.find((candidate) => candidate.id === id);
  }

  create(body: { name: string; factionId: string; cards: DeckCardEntry[] }): DeckDetails {
    this.created += 1;
    const saved = deck(`deck-new-${this.created}`, body.name, body.factionId, body.cards);
    this.decks = [saved, ...this.decks];
    return saved;
  }

  update(id: string, body: { name: string; cards: DeckCardEntry[] }): DeckDetails {
    const saved = { ...this.find(id)!, name: body.name, cards: body.cards };
    this.decks = [saved, ...this.decks.filter((candidate) => candidate.id !== id)];
    return saved;
  }

  delete(id: string): void {
    this.decks = this.decks.filter((candidate) => candidate.id !== id);
  }
}

function deck(id: string, name: string, factionId: string, cards: DeckCardEntry[]): DeckDetails {
  return { id, name, factionId, cards, valid: true, problems: [] };
}

/** Routes the deck API to `store`: list, pool, create, read, update and delete. */
async function mockDecks(page: Page, store: DeckStore): Promise<void> {
  await page.route('**/api/decks', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      await route.fulfill({ status: 201, json: store.create(request.postDataJSON()) });
    } else {
      await route.fulfill({ json: store.summaries() });
    }
  });
  await page.route('**/api/decks/*', async (route: Route) => {
    const request = route.request();
    const id = decodeURIComponent(new URL(request.url()).pathname.split('/').pop()!);
    if (id === 'pool') {
      await route.fulfill({ json: developersPool });
    } else if (store.find(id) === undefined) {
      await route.fulfill({ status: 404, json: { code: 'DECK_NOT_FOUND', message: 'Brak talii' } });
    } else if (request.method() === 'PUT') {
      await route.fulfill({ json: store.update(id, request.postDataJSON()) });
    } else if (request.method() === 'DELETE') {
      store.delete(id);
      await route.fulfill({ status: 204 });
    } else {
      await route.fulfill({ json: store.find(id) });
    }
  });
}

/** Adds `copies` copies of a pool card by clicking it (its name is "Dodaj: <card> (w talii …)"). */
async function add(page: Page, card: string, copies: number): Promise<void> {
  const button = page.getByRole('button', {
    name: new RegExp(`^Dodaj: ${escapeRegExp(card)} \\(`),
  });
  for (let i = 0; i < copies; i++) {
    await button.click();
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('a player builds a deck, swaps a card, plays a match with it and deletes it', async ({
  page,
}) => {
  const store = new DeckStore();
  // The board after the start (also answers the lobby's resume check: a Resume link shows).
  await mockMatch(page, midGame);
  await page.route('**/api/factions', (route) => route.fulfill({ json: factions }));
  await mockDecks(page, store);
  let started: unknown = null;
  await page.route('**/api/matches', async (route) => {
    started = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: midGame });
  });

  // My decks: the two seeded starters.
  await page.goto('/');
  await page.getByRole('link', { name: 'Moje talie' }).click();
  const list = page.getByRole('list', { name: 'Twoje talie' });
  await expect(list.getByRole('listitem')).toHaveCount(2);

  // A new developers deck: the faction first, then the editor.
  await page.getByRole('button', { name: 'Nowa talia' }).click();
  await page.getByRole('radio', { name: /Developerzy/ }).check();
  await page.getByRole('button', { name: 'Złóż talię' }).click();
  await expect(page).toHaveURL(/\/decks\/new\?faction=developers$/);
  await page.getByRole('textbox', { name: 'Nazwa talii' }).fill('Moja talia');
  const save = page.getByRole('button', { name: 'Zapisz talię' });
  for (const entry of developersStarter) {
    const card = developersPool.cards.find((candidate) => candidate.cardId === entry.cardId)!;
    await add(page, card.name, entry.copies);
  }
  await expect(page.getByText('30/30', { exact: true })).toBeVisible();
  await save.click();

  await expect(page).toHaveURL(/\/decks$/);
  await expect(list.getByRole('listitem')).toHaveCount(3);
  expect(store.find('deck-new-1')?.cards).toEqual(developersStarter);

  // Edit: one Coffee out, one Daily standup in.
  await page.getByRole('link', { name: 'Edytuj talię Moja talia' }).click();
  await expect(page.getByRole('heading', { name: 'Edycja talii', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /^Usuń jedną kopię: Kawa z automatu/ }).click();
  await expect(page.getByText('29/30', { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  await add(page, 'Daily standup', 1);
  await save.click();

  await expect(page).toHaveURL(/\/decks$/);
  const edited = store.find('deck-new-1')!.cards.map((entry) => entry.cardId);
  expect(edited).toContain('neu-daily-standup');
  expect(edited).not.toContain('neu-coffee');

  // New match: the list offers the deck, and the start sends its id.
  await page.getByRole('link', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Nowa partia' }).click();
  await page.getByRole('button', { name: 'Graj: Moja talia' }).click();

  await expect(page).toHaveURL(/\/match$/);
  expect(started).toEqual({ deckId: 'deck-new-1' });
  await expect(page.getByRole('button', { name: 'Zakończ turę' })).toBeVisible();

  // Back to My decks: delete it after the confirm step.
  await page.goto('/decks');
  await page.getByRole('button', { name: 'Usuń talię Moja talia' }).click();
  await page.getByRole('button', { name: 'Tak, usuń' }).click();

  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByText('Moja talia')).toHaveCount(0);
  expect(store.find('deck-new-1')).toBeUndefined();
  // Nothing to clean up: the API is mocked per test and the store lives in this test only.
});
