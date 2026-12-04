import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { MatchErrorCode, MatchError, MatchMoveRequest, MatchPush, MatchView } from './match';
import { MatchConnection, MatchTransport } from './match-transport';

type MoveKind = MatchMoveRequest['kind'];

/** A move the table sent, as a spec sees it: answer it with `reply` or `fail`. */
export class FakeSend {
  constructor(
    private readonly transport: FakeMatchTransport,
    readonly requestId: string,
    readonly move: MatchMoveRequest,
  ) {}

  /** Answers the move with a view carrying its `requestId`. */
  reply(view: MatchView): void {
    this.transport.emit(view, this.requestId);
  }

  fail(code: MatchErrorCode, message: string | null = null): void {
    this.transport.fail(code, this.requestId, message);
  }
}

/**
 * A resync the table asked for. `cancelled`: a newer resync superseded it (as the HTTP transport
 * cancels its GET), so it never needs an answer.
 */
export class FakeResync {
  cancelled = false;

  constructor(private readonly transport: FakeMatchTransport) {}

  reply(view: MatchView): void {
    this.transport.emit(view);
  }

  fail(code: MatchErrorCode, message: string | null = null): void {
    this.transport.fail(code, null, message);
  }
}

/**
 * Test double of `MatchTransport` (provide it with `useValue`): records every `send` and `resync`
 * until a spec takes it with `expectSend` / `expectResync`, and lets the spec answer it, or emit
 * views and errors nobody asked for. `verify()` (in `afterEach`) fails on anything left unanswered,
 * like `HttpTestingController.verify()`. Answers are delivered synchronously.
 */
export class FakeMatchTransport extends MatchTransport {
  private readonly viewSubject = new Subject<MatchPush>();
  private readonly errorSubject = new Subject<MatchError>();
  readonly views = this.viewSubject.asObservable();
  readonly errors = this.errorSubject.asObservable();
  /** Starts `up` (the fake has no socket); a spec moves it with `setConnection`. */
  private readonly connectionState = signal<MatchConnection>('up');
  readonly connection = this.connectionState.asReadonly();
  private nextRequest = 0;
  private sends: FakeSend[] = [];
  private resyncs: FakeResync[] = [];
  private lastSend: FakeSend | null = null;

  send(move: MatchMoveRequest): string {
    const sent = new FakeSend(this, `fake-${++this.nextRequest}`, move);
    this.sends.push(sent);
    this.lastSend = sent;
    return sent.requestId;
  }

  /** How many times `disconnect` was called. */
  disconnects = 0;

  disconnect(): void {
    this.disconnects++;
  }

  resync(): void {
    for (const earlier of this.resyncs) {
      earlier.cancelled = true;
    }
    this.resyncs.push(new FakeResync(this));
  }

  /** Takes the one move sent since the last expectation (of `kind`, when given); throws otherwise. */
  expectSend(kind?: MoveKind): FakeSend {
    const matching = this.sends.filter((sent) => kind === undefined || sent.move.kind === kind);
    if (matching.length !== 1) {
      throw new Error(
        `Expected one '${kind ?? 'any'}' move, found ${matching.length}: ${this.describeSends()}`,
      );
    }
    this.sends = this.sends.filter((sent) => sent !== matching[0]);
    return matching[0];
  }

  /** Throws when a move (of `kind`, when given) was sent and not taken yet. */
  expectNoSend(kind?: MoveKind): void {
    if (this.sends.some((sent) => kind === undefined || sent.move.kind === kind)) {
      throw new Error(`Expected no '${kind ?? 'any'}' move, found: ${this.describeSends()}`);
    }
  }

  /** Takes the one live resync (dropping superseded ones); throws when there is none or several. */
  expectResync(): FakeResync {
    const live = this.resyncs.filter((resync) => !resync.cancelled);
    if (live.length !== 1) {
      throw new Error(`Expected one resync, found ${live.length}`);
    }
    this.resyncs = [];
    return live[0];
  }

  /** Takes every resync asked for since the last expectation, superseded ones included. */
  matchResyncs(): FakeResync[] {
    const all = this.resyncs;
    this.resyncs = [];
    return all;
  }

  /** Throws when a live resync was asked for and not taken yet. */
  expectNoResync(): void {
    if (this.resyncs.some((resync) => !resync.cancelled)) {
      throw new Error('Expected no resync');
    }
  }

  /** Answers the last move sent (taken or not) with a view carrying its `requestId`. */
  reply(view: MatchView): void {
    if (this.lastSend === null) {
      throw new Error('No move was sent');
    }
    this.lastSend.reply(view);
  }

  /** Sets the connection state, as the socket opening, dropping or coming back would. */
  setConnection(state: MatchConnection): void {
    this.connectionState.set(state);
  }

  /** Emits a view; without `requestId` it is one no move asked for (a resync or a push). */
  emit(view: MatchView, requestId: string | null = null): void {
    this.viewSubject.next({ requestId, view });
  }

  fail(code: MatchErrorCode, requestId: string | null = null, message: string | null = null): void {
    this.errorSubject.next({ requestId, code, message });
  }

  /** Throws when a move or a live resync was never taken by an expectation. */
  verify(): void {
    const resyncs = this.resyncs.filter((resync) => !resync.cancelled).length;
    if (this.sends.length > 0 || resyncs > 0) {
      throw new Error(
        `Unexpected transport calls: moves ${this.describeSends()}, resyncs ${resyncs}`,
      );
    }
  }

  private describeSends(): string {
    return JSON.stringify(this.sends.map((sent) => sent.move));
  }
}
