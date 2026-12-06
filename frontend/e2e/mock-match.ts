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
  /**
   * The view a move is answered with, by its destination (e.g. `/app/match.resign`); `match` by
   * default.
   */
  answer?: (destination: string) => MatchView;
  /**
   * The view each `/api/matches/**` request (the current match, also the socket's resync) is
   * answered with, read per request; `match` by default.
   */
  current?: () => MatchView;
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
  /**
   * Pushes a view nobody asked for (no `requestId`), as the server does for the other player's
   * move or the friend's join. The page must have subscribed to its match queue.
   */
  push(view: MatchView): void;
  /**
   * Closes the page's current match socket, as a dropped connection does. The client reconnects
   * on its own: each new socket is a new STOMP session of this mock.
   */
  drop(): void;
  /** How many STOMP sessions have subscribed to the match queue so far (one per connection). */
  sessions(): number;
}

/**
 * Drives the board without a backend: `/api/me` answers signed in, every `/api/matches/**` request
 * (the current match) answers with `match`, and the match socket (`/api/ws`) speaks just enough
 * STOMP to accept the connection and answer every move with `match` (or `answer`'s view, carrying
 * the move's `requestId`), and lets the test push views nobody asked for or drop the socket. Every
 * reconnect is accepted as a new session. `current` changes the view the GETs answer with. Card art
 * (`/media/cards/**`) answers 404 by default, so every card shows the placeholder whatever image
 * files exist; with `art: true` the cards load their images from the production build.
 */
export async function mockMatch(
  page: Page,
  match: MatchView,
  { art = false, answer = () => match, current = () => match }: MockMatchOptions = {},
): Promise<MockMatchSocket> {
  await page.route('**/api/me', (route) => route.fulfill({ json: signedInPlayer }));
  await page.route('**/api/matches/**', (route) => route.fulfill({ json: current() }));
  if (!art) {
    await page.route('**/media/cards/**', (route) => route.fulfill({ status: 404 }));
  }
  const frames: StompFrame[] = [];
  /** The broker of the latest socket; pushes and drops go to it. */
  let broker: StompBroker | null = null;
  let sessions = 0;
  await page.routeWebSocket('**/api/ws', (socket) => {
    broker = stompBroker(socket, answer, frames, () => sessions++);
  });
  const latest = (): StompBroker => {
    if (broker === null) {
      throw new Error('The page has not opened the match socket');
    }
    return broker;
  };
  return {
    frames,
    sends: () => frames.filter((frame) => frame.command === 'SEND'),
    push: (view) => latest().push(view),
    drop: () => latest().drop(),
    sessions: () => sessions,
  };
}

interface StompBroker {
  push(view: MatchView): void;
  drop(): void;
}

/**
 * A minimal STOMP 1.2 broker for one socket: CONNECTED, then a MESSAGE per SEND. `subscribed` is
 * called when the session subscribes to the match queue.
 */
function stompBroker(
  socket: WebSocketRoute,
  answer: (destination: string) => MatchView,
  frames: StompFrame[],
  subscribed: () => void,
): StompBroker {
  /** Subscription ids by destination. */
  const subscriptions = new Map<string, string>();
  let messageId = 0;
  const send = (requestId: string | null, view: MatchView): void => {
    const subscription = subscriptions.get('/user/queue/match');
    if (subscription === undefined) {
      throw new Error('The page has not subscribed to /user/queue/match');
    }
    socket.send(
      encodeFrame(
        'MESSAGE',
        {
          destination: '/user/queue/match',
          subscription,
          'message-id': String(++messageId),
          'content-type': 'application/json',
        },
        JSON.stringify({ requestId, view }),
      ),
    );
  };
  socket.onMessage((data) => {
    const text = typeof data === 'string' ? data : data.toString('utf8');
    for (const frame of parseFrames(text)) {
      frames.push(frame);
      if (frame.command === 'CONNECT' || frame.command === 'STOMP') {
        // No heart-beats: the tests may freeze the page clock.
        socket.send(encodeFrame('CONNECTED', { version: '1.2', 'heart-beat': '0,0' }));
      } else if (frame.command === 'SUBSCRIBE') {
        subscriptions.set(frame.headers['destination'], frame.headers['id']);
        if (frame.headers['destination'] === '/user/queue/match') {
          subscribed();
        }
      } else if (frame.command === 'SEND' && subscriptions.has('/user/queue/match')) {
        const { requestId } = JSON.parse(frame.body) as { requestId: string };
        send(requestId, answer(frame.headers['destination']));
      }
    }
  });
  return {
    push: (view) => send(null, view),
    // The page gets a close event with this code (1001, going away: a server restart). stompjs
    // reconnects after any close while it is active, whatever the code.
    drop: () => void socket.close({ code: 1001, reason: 'e2e drop' }),
  };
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
