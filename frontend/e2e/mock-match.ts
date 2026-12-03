import type { Page, WebSocketRoute } from '@playwright/test';
import type { Player } from '../src/app/auth.service';
import type { MatchView } from '../src/app/game/match';

/** The signed-in probe's answer: authGuard lets the board route through. */
export const signedInPlayer: Player = {
  provider: 'github',
  displayName: 'Gracz E2E',
  avatarUrl: null,
};

export interface MockMatchOptions {
  /** Lets `/media/cards/**` through to the built art files instead of answering 404. */
  art?: boolean;
}

/** A STOMP frame the page sent over the mocked match socket. */
export interface StompFrame {
  command: string;
  headers: Record<string, string>;
  body: string;
}

/** What the page sent over the mocked match socket, for a test to assert on. */
export interface MockMatchSocket {
  /** Every frame received, in order (CONNECT, SUBSCRIBE, SEND...). */
  readonly frames: StompFrame[];
  /** The SEND frames only: the moves. */
  sends(): StompFrame[];
}

/**
 * Drives the board without a backend: `/api/me` answers signed in, every `/api/matches/**` request
 * (the current match) answers with `match`, and the match socket (`/api/ws`) speaks just enough
 * STOMP to accept the connection and answer every move with `match` (carrying the move's
 * `requestId`). Card art (`/media/cards/**`) answers 404 by default, so every card shows the
 * placeholder whatever image files exist; with `art: true` the cards load their images from the
 * production build.
 */
export async function mockMatch(
  page: Page,
  match: MatchView,
  { art = false }: MockMatchOptions = {},
): Promise<MockMatchSocket> {
  await page.route('**/api/me', (route) => route.fulfill({ json: signedInPlayer }));
  await page.route('**/api/matches/**', (route) => route.fulfill({ json: match }));
  if (!art) {
    await page.route('**/media/cards/**', (route) => route.fulfill({ status: 404 }));
  }
  const frames: StompFrame[] = [];
  await page.routeWebSocket('**/api/ws', (socket) => stompBroker(socket, match, frames));
  return {
    frames,
    sends: () => frames.filter((frame) => frame.command === 'SEND'),
  };
}

/** A minimal STOMP 1.2 broker for one socket: CONNECTED, then a MESSAGE per SEND. */
function stompBroker(socket: WebSocketRoute, match: MatchView, frames: StompFrame[]): void {
  /** Subscription ids by destination. */
  const subscriptions = new Map<string, string>();
  let messageId = 0;
  socket.onMessage((data) => {
    const text = typeof data === 'string' ? data : data.toString('utf8');
    for (const frame of parseFrames(text)) {
      frames.push(frame);
      if (frame.command === 'CONNECT' || frame.command === 'STOMP') {
        // No heart-beats: the tests may freeze the page clock.
        socket.send(encodeFrame('CONNECTED', { version: '1.2', 'heart-beat': '0,0' }));
      } else if (frame.command === 'SUBSCRIBE') {
        subscriptions.set(frame.headers['destination'], frame.headers['id']);
      } else if (frame.command === 'SEND') {
        const subscription = subscriptions.get('/user/queue/match');
        const { requestId } = JSON.parse(frame.body) as { requestId: string };
        if (subscription !== undefined) {
          socket.send(
            encodeFrame(
              'MESSAGE',
              {
                destination: '/user/queue/match',
                subscription,
                'message-id': String(++messageId),
                'content-type': 'application/json',
              },
              JSON.stringify({ requestId, view: match }),
            ),
          );
        }
      }
    }
  });
}

/** Splits a WebSocket message into STOMP frames (NUL-terminated; bare EOLs are heart-beats). */
function parseFrames(text: string): StompFrame[] {
  return text
    .split('\0')
    .map((raw) => raw.replace(/^(\r?\n)+/, ''))
    .filter((raw) => raw.length > 0)
    .map((raw) => {
      const split = raw.search(/\r?\n\r?\n/);
      const head = split < 0 ? raw : raw.slice(0, split);
      const body = split < 0 ? '' : raw.slice(split).replace(/^\r?\n\r?\n/, '');
      const [command, ...lines] = head.split(/\r?\n/);
      const headers: Record<string, string> = {};
      for (const line of lines) {
        const colon = line.indexOf(':');
        if (colon > 0 && !(line.slice(0, colon) in headers)) {
          headers[line.slice(0, colon)] = line.slice(colon + 1);
        }
      }
      return { command, headers, body };
    });
}

function encodeFrame(command: string, headers: Record<string, string>, body = ''): string {
  const lines = Object.entries(headers).map(([name, value]) => `${name}:${value}`);
  return `${command}\n${lines.join('\n')}\n\n${body}\0`;
}
