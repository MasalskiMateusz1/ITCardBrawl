import type {
  Client,
  IFrame,
  IMessage,
  IPublishParams,
  StompConfig,
  StompHeaders,
  StompSubscription,
} from '@stomp/stompjs';
import { StompClient } from './stomp-match-transport';

/**
 * Test double of the stompjs `Client` (provide it with `fakeStompClientFactory`): records what the
 * transport does with it and lets a spec play the broker's part (accept the CONNECT, deliver
 * frames, drop the socket). Everything runs synchronously, except `beforeConnect`, which stompjs
 * awaits.
 */
export class FakeStompClient {
  connected = false;
  activations = 0;
  deactivations = 0;
  connectHeaders: StompHeaders = {};
  readonly published: IPublishParams[] = [];
  /** The latest subscription per destination (a reconnect subscribes again). */
  readonly subscriptions = new Map<string, (message: IMessage) => void>();
  subscribeCalls = 0;

  constructor(readonly config: StompConfig) {}

  activate(): void {
    this.activations++;
  }

  deactivate(): Promise<void> {
    this.deactivations++;
    this.connected = false;
    return Promise.resolve();
  }

  publish(params: IPublishParams): void {
    this.published.push(params);
  }

  subscribe(destination: string, callback: (message: IMessage) => void): StompSubscription {
    this.subscribeCalls++;
    this.subscriptions.set(destination, callback);
    return { id: destination, unsubscribe: () => undefined };
  }

  /** The broker accepts a CONNECT: `beforeConnect` sets its headers, then `onConnect` runs. */
  async acceptConnect(): Promise<void> {
    await this.config.beforeConnect?.(this as unknown as Client);
    this.connected = true;
    this.config.onConnect?.({} as IFrame);
  }

  /**
   * A connection attempt whose socket closes before CONNECTED (e.g. the handshake answered 401);
   * stompjs would retry after a delay.
   */
  async refuseConnect(): Promise<void> {
    await this.config.beforeConnect?.(this as unknown as Client);
    this.connected = false;
    this.config.onWebSocketClose?.({} as CloseEvent);
  }

  /** The socket closes (network, proxy restart); stompjs would reconnect after a delay. */
  dropSocket(): void {
    this.connected = false;
    this.config.onWebSocketClose?.({} as CloseEvent);
  }

  /** The broker answers with an ERROR frame (and closes the connection). */
  stompError(): void {
    this.config.onStompError?.({} as IFrame);
  }

  deliver(destination: string, body: unknown): void {
    const callback = this.subscriptions.get(destination);
    if (callback === undefined) {
      throw new Error(`No subscription to ${destination}`);
    }
    callback({ body: JSON.stringify(body) } as IMessage);
  }
}

/**
 * A `STOMP_CLIENT_FACTORY` that creates a `FakeStompClient` per call and appends it to `clients`
 * (the latest one is the transport's current client).
 */
export function fakeStompClientFactory(
  clients: FakeStompClient[],
): (config: StompConfig) => StompClient {
  return (config) => {
    const client = new FakeStompClient(config);
    clients.push(client);
    return client as unknown as StompClient;
  };
}
