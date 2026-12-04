// Risk: moves travel only over the STOMP socket (context/changes/pvp/plan.md, Phase 4). A move made on
// the board must leave as a SEND on /app/match.<kind> with the CSRF token on CONNECT and the UI
// language on the SEND, and its pushed answer (matched by requestId) must release the board.
// Risk: a dropped socket (context/changes/testing-table-playback-queueing/plan.md, Phase 5). The
// real stompjs client must reconnect on its own after the close event, the table must say the
// connection is lost meanwhile, and the resync after the reconnect must bring the board up to date
// without a reload.
import { expect, test } from '@playwright/test';
import type { MatchView } from '../src/app/game/match';
import { midGame } from './fixtures/mid-game';
import { mockMatch } from './mock-match';

test('end of turn goes out over the socket and its pushed answer releases the board', async ({
  page,
  baseURL,
}) => {
  await page.context().addCookies([{ name: 'XSRF-TOKEN', value: 'e2e-token', url: baseURL }]);
  const socket = await mockMatch(page, midGame);

  await page.goto('/match');
  const endTurn = page.getByRole('button', { name: 'Zakończ turę' });
  await expect(endTurn).toBeEnabled();
  // The table subscribes to its queues once the socket is up.
  await expect
    .poll(() => socket.frames.filter((frame) => frame.command === 'SUBSCRIBE').length)
    .toBe(2);

  await endTurn.click();

  await expect.poll(() => socket.sends().length).toBe(1);
  const [send] = socket.sends();
  expect(send.headers['destination']).toBe('/app/match.end-turn');
  expect(send.headers['Accept-Language']).toBe('pl');
  const body = JSON.parse(send.body) as Record<string, unknown>;
  expect(body).toEqual({ matchId: 'e2e-mid-game', turn: 5, requestId: expect.any(String) });

  const connect = socket.frames.find((frame) => frame.command === 'CONNECT');
  expect(connect?.headers['X-XSRF-TOKEN']).toBe('e2e-token');
  // The answer carried the move's requestId: the board is released, with no error.
  await expect(endTurn).toBeEnabled();
  await expect(page.getByText('Nie udało się wykonać ruchu')).toHaveCount(0);
  // Nothing to clean up: the API and the socket are mocked per test and the test creates no data.
});

test('a dropped socket shows the notice, reconnects and resyncs the board without a reload', async ({
  page,
}) => {
  // No page clock: the client's 1 s reconnect backoff runs in real time. A frozen clock would need
  // `page.clock.runFor` past the delay and then slices for the redraw (see pvp.spec.ts), for no
  // gain: nothing here depends on the time shown.
  /** The server moved on while the socket was down: turn 7, with a newer version than the first. */
  const movedOn: MatchView = {
    ...midGame,
    version: midGame.version + 3,
    turn: { ...midGame.turn, number: 7 },
  };
  let served = midGame;
  const socket = await mockMatch(page, midGame, { current: () => served });
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      navigations++;
    }
  });

  await page.goto('/match');
  await expect(page.getByText('Tura 5 — Twoja tura')).toBeVisible();
  await expect.poll(() => socket.sessions()).toBe(1);
  // A reload or a navigation would lose this marker and count a navigation.
  await page.evaluate(() => Object.assign(window, { e2eSameDocument: true }));
  const navigationsBefore = navigations;

  socket.drop();

  const notice = page.getByText('Utracono połączenie z grą — przywracamy je…');
  await expect(notice).toBeVisible();
  // Only now does the server answer with the newer view: it can reach the board only through the
  // resync after the reconnect.
  served = movedOn;
  await expect(page.getByText('Tura 5 — Twoja tura')).toBeVisible();

  await expect.poll(() => socket.sessions()).toBe(2);
  await expect(page.getByText('Tura 7 — Twoja tura')).toBeVisible();
  await expect(notice).toHaveCount(0);
  expect(await page.evaluate(() => 'e2eSameDocument' in window)).toBe(true);
  expect(navigations).toBe(navigationsBefore);
  await expect(page).toHaveURL(/\/match$/);
});
