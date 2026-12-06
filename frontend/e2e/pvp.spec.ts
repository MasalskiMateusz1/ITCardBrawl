// Risk: a match between two players (context/changes/pvp/plan.md, Phase 6). The host's invite must
// open the table when the friend's join is pushed, the join link must show who invites and start
// the match, the other player's move must arrive as a push, play out and hand the turn back, and a
// resign must end the match with the backend's wording. The API and the socket are mocked.
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { DeckSummary } from '../src/app/game/deck';
import type { BoardCharacter, FactionSummary, MatchView } from '../src/app/game/match';
import { midGame } from './fixtures/mid-game';
import { mockMatch } from './mock-match';

const FACTIONS: FactionSummary[] = [
  {
    id: 'developers',
    name: 'Developerzy',
    description: 'Szybki kod, szybkie poprawki',
    keywords: [],
    showcase: [],
  },
  {
    id: 'testers',
    name: 'Testerzy',
    description: 'Jakość ponad wszystko',
    keywords: [],
    showcase: [],
  },
];

/** The player's decks: a match start sends the id of the first valid one of the chosen faction. */
const DECKS: DeckSummary[] = [
  { id: 'deck-dev', name: 'Developerzy', factionId: 'developers', cardCount: 30, valid: true },
  { id: 'deck-tst', name: 'Testerzy', factionId: 'testers', cardCount: 30, valid: true },
];

/** The mid-game board against Ada, a human: her name on her panel, a countdown on both turns. */
const pvp: MatchView = {
  ...midGame,
  matchId: 'e2e-pvp',
  mode: 'PVP',
  turn: { number: 5, active: 'PLAYER', timeLimitSeconds: 60, bonusSeconds: 0 },
  opponent: { ...midGame.opponent, profile: { displayName: 'Ada Lovelace', avatarUrl: null } },
};

/** Ada's turn 6: the player waits. */
const adasTurn: MatchView = {
  ...pvp,
  turn: { number: 6, active: 'OPPONENT', timeLimitSeconds: 60, bonusSeconds: 0 },
  player: { ...pvp.player, hand: pvp.player.hand.map((card) => ({ ...card, playable: false })) },
};

/** Ada's QA intern, played on her turn. */
const intern: BoardCharacter = {
  instanceId: 203,
  cardId: 'tst-intern',
  name: 'Stażysta QA',
  attack: 1,
  health: 1,
  damage: 0,
  canAttack: false,
  ability: { keyword: 'ON_PLAY_DAMAGE', text: 'Po zagraniu: zadaj przeciwnikowi 1 obrażenie' },
  baseAttack: 1,
  baseHealth: 1,
  keywords: ['ON_PLAY_DAMAGE'],
  trapped: false,
  attackTargets: [],
  cost: 1,
  faction: 'testers',
};

/** How long Ada's card is revealed before it lands on her board. */
const PLAY_MS = 1200;

/**
 * Ada played her intern and ended her turn: the push shows the card played, then it is the
 * player's turn 7.
 */
const afterAdasMove: MatchView = {
  ...pvp,
  turn: { number: 7, active: 'PLAYER', timeLimitSeconds: 60, bonusSeconds: 0 },
  opponent: {
    ...pvp.opponent,
    handCount: pvp.opponent.handCount - 1,
    board: [...pvp.opponent.board, intern],
  },
  log: [
    ...pvp.log,
    { side: 'OPPONENT', text: 'Przeciwnik zagrywa: Stażysta QA', reason: false },
    { side: 'PLAYER', text: 'Twoja tura 7', reason: false },
  ],
  actions: [
    {
      type: 'PLAY',
      side: 'OPPONENT',
      instanceId: 203,
      card: {
        cardId: 'tst-intern',
        faction: 'testers',
        type: 'CHARACTER',
        name: 'Stażysta QA',
        cost: 1,
        attack: 1,
        health: 1,
        ability: intern.ability,
        text: 'Klika wszystko naraz.',
        effects: [],
        duration: null,
      },
      durationMs: PLAY_MS,
    },
  ],
  fxMs: PLAY_MS,
};

/** The player resigned: Ada wins. */
const resigned: MatchView = {
  ...pvp,
  status: 'FINISHED',
  result: { winner: 'OPPONENT', reason: 'RESIGNED' },
  log: [...pvp.log, { side: 'PLAYER', text: 'Przegrywasz: poddajesz partię', reason: false }],
};

function inMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

/** The board is drawn and the page subscribed to its match queue, so pushes reach it. */
async function subscribed(socket: { frames: { command: string }[] }): Promise<void> {
  await expect
    .poll(() => socket.frames.filter((frame) => frame.command === 'SUBSCRIBE').length)
    .toBe(2);
}

/**
 * Advances the frozen clock in short slices until `locator` passes `check`: a push arrives in real
 * time, but the page draws it (and plays its FX) only on its next (fake) timers and frames.
 */
async function until(page: Page, check: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(16);
    await check();
  }).toPass({ intervals: [0] });
}

function visible(locator: Locator): () => Promise<void> {
  return () => expect(locator).toBeVisible({ timeout: 50 });
}

test('the host creates an invite, and the pushed match of the friend opens the table', async ({
  page,
}) => {
  const socket = await mockMatch(page, pvp);
  // Before the friend joins the host has no match yet (registered later: it wins over mockMatch's).
  await page.route('**/api/matches/current', (route) => route.fulfill({ status: 404 }));
  await page.route('**/api/factions', (route) => route.fulfill({ json: FACTIONS }));
  await page.route('**/api/invites/current', (route) => route.fulfill({ status: 404 }));
  await page.route('**/api/decks', (route) => route.fulfill({ json: DECKS }));
  let created: unknown = null;
  await page.route('**/api/invites', (route) => {
    created = route.request().postDataJSON();
    return route.fulfill({
      status: 201,
      json: {
        code: 'ABC234',
        expiresAt: inMinutes(15),
        factionId: 'developers',
        deckName: 'Developerzy',
      },
    });
  });

  await page.goto('/');
  await page.getByRole('link', { name: 'Zagraj ze znajomym' }).click();
  // Clicking a faction tile creates the invite straight away.
  await page.getByRole('button', { name: 'Utwórz zaproszenie jako Developerzy' }).click();

  await expect(page.getByText('ABC234')).toBeVisible();
  expect(created).toEqual({ deckId: 'deck-dev' });
  await expect(page.getByRole('textbox', { name: 'Link dla znajomego' })).toHaveValue(
    /\/join\/ABC234$/,
  );
  await expect(page.getByText('Czekamy, aż znajomy dołączy…')).toBeVisible();

  // The friend joins: the server pushes the new match to the host.
  await subscribed(socket);
  socket.push(pvp);

  await expect(page).toHaveURL(/\/match$/);
  const adasPanel = page.getByRole('region', { name: 'Status przeciwnika' });
  await expect(adasPanel.getByText('Ada Lovelace')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zakończ turę' })).toBeEnabled();
  // Nothing to clean up: the API and the socket are mocked per test and the test creates no data.
});

test('the join link shows who invites and starts the match with the chosen faction', async ({
  page,
}) => {
  await mockMatch(page, pvp);
  await page.route('**/api/factions', (route) => route.fulfill({ json: FACTIONS }));
  await page.route('**/api/invites/ABC234', (route) =>
    route.fulfill({
      json: {
        hostName: 'Ada Lovelace',
        hostAvatarUrl: null,
        hostFactionId: 'testers',
        hostDeckName: 'Testerzy',
        expiresAt: inMinutes(10),
      },
    }),
  );
  await page.route('**/api/decks', (route) => route.fulfill({ json: DECKS }));
  let joined: unknown = null;
  await page.route('**/api/invites/ABC234/join', (route) => {
    joined = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: pvp });
  });

  await page.goto('/join/ABC234');

  await expect(page.getByText('Zaprasza Cię: Ada Lovelace')).toBeVisible();
  await expect(page.getByText('Frakcja zapraszającego: Testerzy')).toBeVisible();
  await page.getByRole('button', { name: 'Dołącz jako Testerzy' }).click();

  await expect(page).toHaveURL(/\/match$/);
  expect(joined).toEqual({ deckId: 'deck-tst' });
  await expect(page.getByText('Tura 5 — Twoja tura')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Status przeciwnika' }).getByText('Ada Lovelace'),
  ).toBeVisible();
});

test("the other player's move is pushed, played out, and hands the turn back", async ({ page }) => {
  // The heart-beat is off in the mock (heart-beat:0,0), so the frozen clock cannot drop the socket.
  await page.clock.install({ time: new Date('2026-01-05T10:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-05T10:01:00Z'));
  const socket = await mockMatch(page, adasTurn);

  await page.goto('/match');
  const waiting = page.getByText('Czekamy na ruch przeciwnika…');
  await until(page, visible(waiting));
  await expect(page.getByRole('timer')).toHaveText(/Przeciwnik: 60 s/);
  await expect(page.getByRole('button', { name: 'Zakończ turę' })).toBeDisabled();
  await subscribed(socket);

  socket.push(afterAdasMove);

  // Ada's card is revealed first, over the board as it was: still her turn, nothing to press.
  const endTurn = page.getByRole('button', { name: 'Zakończ turę' });
  const opponentZone = page.getByRole('region', { name: 'Przeciwnik', exact: true });
  await until(page, visible(page.locator('app-fx-layer .reveal').getByText('Stażysta QA')));
  await expect(endTurn).toBeDisabled();
  await expect(opponentZone.getByRole('button', { name: 'Stażysta QA' })).toHaveCount(0);

  // Once the card has landed the turn is the player's.
  await page.clock.runFor(PLAY_MS);
  await until(page, async () => {
    await expect(endTurn).toBeEnabled({ timeout: 50 });
  });
  await expect(page.getByText('Tura 7 — Twoja tura')).toBeVisible();
  await expect(waiting).toHaveCount(0);
  await expect(opponentZone.getByRole('button', { name: 'Stażysta QA' })).toBeVisible();
  // The player's own countdown took over (it already runs while the card lands).
  await expect(page.getByRole('timer')).toHaveText(/Pozostało: (60|59) s/);
  await expect(page.getByText('Przeciwnik zagrywa: Stażysta QA')).toBeVisible();
});

test('accepts a pushed rematch offer on the result screen', async ({ page }) => {
  const socket = await mockMatch(page, resigned);
  await page.route('**/api/factions', (route) => route.fulfill({ json: FACTIONS }));
  await page.route('**/api/decks', (route) => route.fulfill({ json: DECKS }));
  await page.route('**/api/matches/e2e-pvp/rematch/accept', (route) => {
    expect(route.request().postDataJSON()).toEqual({ deckId: 'deck-tst' });
    return route.fulfill({ status: 201, json: { ...pvp, matchId: 'rematch' } });
  });
  await page.goto('/match');
  const dialog = page.getByRole('dialog', { name: 'Przegrana' });
  await expect(dialog).toBeVisible();
  await subscribed(socket);
  // The socket's connect resync (GET /api/matches/current) may still be in flight: its view, without
  // the offer, would replace a push that came first. Push again until the offer stays shown (an
  // identical view is ignored, so a repeat push changes nothing).
  const offered: MatchView = {
    ...resigned,
    rematch: {
      state: 'OFFERED',
      byMe: false,
      factionId: 'developers',
      deckName: 'Developerzy',
      reason: null,
    },
  };
  await expect(async () => {
    socket.push(offered);
    await expect(dialog.getByText(/Ada Lovelace chce rewanżu/)).toBeVisible({ timeout: 500 });
  }).toPass();
  await dialog.getByRole('radio', { name: /Testerzy/ }).check();
  await dialog.getByRole('button', { name: 'Przyjmij' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Zakończ turę' })).toBeEnabled();
});

test('resigning asks first, then ends the match with the result for both', async ({ page }) => {
  const socket = await mockMatch(page, pvp, {
    answer: (destination) => (destination === '/app/match.resign' ? resigned : pvp),
  });

  await page.goto('/match');
  await expect(page.getByRole('button', { name: 'Zakończ turę' })).toBeEnabled();
  await subscribed(socket);

  await page.getByRole('button', { name: 'Poddaj partię' }).click();
  const confirm = page.getByRole('dialog', { name: 'Poddać partię?' });
  await expect(confirm).toBeVisible();
  expect(socket.sends()).toEqual([]);
  await confirm.getByRole('button', { name: 'Tak, poddaję' }).click();

  const result = page.getByRole('dialog', { name: 'Przegrana' });
  await expect(result).toBeVisible();
  await expect(result.getByText('Przegrywasz: poddajesz partię')).toBeVisible();
  const [send] = socket.sends();
  expect(send.headers['destination']).toBe('/app/match.resign');
  expect(JSON.parse(send.body)).toEqual({ matchId: 'e2e-pvp', requestId: expect.any(String) });
  await expect(page.getByRole('button', { name: 'Poddaj partię' })).toHaveCount(0);
});
