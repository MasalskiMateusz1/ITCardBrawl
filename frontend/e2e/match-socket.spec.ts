// Risk: moves travel only over the STOMP socket (context/changes/pvp/plan.md, Phase 4). A move made on
// the board must leave as a SEND on /app/match.<kind> with the CSRF token on CONNECT and the UI
// language on the SEND, and its pushed answer (matched by requestId) must release the board.
import { expect, test } from '@playwright/test';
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
