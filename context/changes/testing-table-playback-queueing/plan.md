# Match-Table Playback, Queueing and Reconnect (test-plan Phase 2) Implementation Plan

## Overview

These specs and one e2e test prove two things about the match table. First, views that arrive during a replay or an FX are shown after it, in arrival order, exactly once, and the table always becomes usable again (risk #2). Second, after a dropped socket the table resyncs to the server state without a page reload, and a stale answer can never overwrite a newer view (risk #5).

Research found that these are real bugs, not only missing tests, so this change also fixes them. Each fix is proven by a test that was red first:

- **Stale resync rollback (races A/B).** This is the archived PvP finding F2. It was recorded as fixed, but it is not.
- **Older queued view drained after the pending answer (race C).**
- **Leaked `reloadAfterReplay`.** It can drop queued views.
- **Leftover `moveFailed` after a reconnect.**

Two small user-facing additions make the reconnect visible and detectable: a connection notice, and broker heartbeats.

## Current State Analysis

From `research.md` (anchors are at commit `7bf7afc`):

- **One dispatcher.** `onView` (`frontend/src/app/match-table/match-table.ts:1461-1478`) handles, in order:
  1. the pending answer → shown;
  2. `null` while `awaitingResync` → shown;
  3. `busy()` → queued;
  4. otherwise → `showIfChanged`, a JSON compare (`:1484-1488`).

  `whenIdle` drains the FIFO (`:1548-1553`). `loadMatch` drops the queue and resyncs (`:1781-1785`).
- **Resync answers and pushes look the same.** Both carry `requestId: null`:
  - resync answer: `frontend/src/app/game/stomp-match-transport.ts:133`;
  - push: `:208-215`.

  `MatchView` has no version (`frontend/src/app/game/match.ts:442-455`; backend `src/main/java/com/example/itcardbrawl/api/MatchView.java:40`). The server orders STOMP pushes per side by entry version (Phase 1, `MatchUpdates`). HTTP answers are not ordered. `MatchOutcome.version()` already exists at every construction site.
- **`reloadAfterReplay` leaks.** It is set when a replay starts during a resync (`match-table.ts:1605-1608`) and is consumed only in `finishReplay` (`:1639`). `stopReplay` (`:1690-1697`) does not reset it.
- **Moves in flight at a drop.** They fail with `FAILED` → `moveFailed` (`match-table.ts:1491-1523`), with no retry. The message stays after the reconnect resync, because only the awaited-resync branch clears `error`.
- **Reconnect itself.**
  - It backs off from 1 s to 10 s and resubscribes, then resyncs after every connect (`stomp-match-transport.ts:58-60`, `:183-200`).
  - The table learns nothing about the connection: there is no UI or i18n for it.
  - The simple broker has no heartbeat or TaskScheduler (`src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java:39`).
- **Tests.**
  - `match-table.spec.ts` uses `FakeMatchTransport`, fake timers and DOM assertions (`:296`, `:303-309`, `:3003-3007`). Only one view is queued during a playback (`:3163`). `:3195` asserts the race-C order.
  - `FakeStompClient` is private to `stomp-match-transport.spec.ts:34`.
  - The e2e STOMP mock (`frontend/e2e/mock-match.ts:62-124`) cannot close the socket and serves one fixed GET answer. An e2e already works around race B (`frontend/e2e/pvp.spec.ts:258-262`, commit `2be6e4e`).

## Desired End State

`npx ng test --watch=false`, `./mvnw -B verify` and the e2e suite hold this contract:

- **Queue (risk #2).** Several views that arrive during a replay, the player's own FX or a pending move are shown afterwards:
  - in arrival order;
  - each at most once;
  - never one older than the newest view already accepted for that match.

  The table always returns to a usable state (enabled controls, countdown running). A resync drops the queue. A replay cut short leaves no stray resync behind.
- **Freshness (races A/B/C).** Every `MatchView` carries the server entry version. The table ignores a view strictly older than the newest it accepted for the same match id, whatever the source: push, move answer, resync answer or queued view. An older pending answer still settles the move.
- **Reconnect (risk #5).**
  - Through the real `StompMatchTransport`, a socket drop followed by a reconnect resyncs the table without a reload.
  - A push arriving before or after the reconnect GET leaves the newest view shown.
  - A move failed by the drop no longer shows `moveFailed` once the connection is back.
- **Visible and detectable.**
  - While an established socket is down, the table shows a connection notice. It goes away on reconnect.
  - The broker negotiates heartbeats, so silent drops are detected.
  - One e2e test proves drop → notice → reconnect → changed board without a reload → notice gone.

`context/foundation/test-plan.md` §6.2, §6.3 and §6.6 describe how to add the next table and transport test.

### Key Discoveries:

- `MatchOutcome.version` is set at all three construction sites, and `seenBy` keeps it (Phase 1). So `MatchViewRenderer` can copy it, with no new service read.
- `showIfChanged` compares the full JSON (`match-table.ts:1484-1488`). Once a version is added, a resync that only bumped the version (for example, a pending-replay clear) would re-show the same state and cut the hand fly-in, which `:3255` guards against. The compare must exclude the version.
- A replay's steps are intermediate states, so "the newest accepted" must be tracked as the highest version accepted per match id, not read from the board shown mid-replay.
- In `mockMatch`, the e2e mock answers CONNECT with `heart-beat:0,0` (`frontend/e2e/mock-match.ts:114`). Heartbeats therefore stay off in e2e, and the frozen page clock keeps working.
- `mockSignedIn` refuses the socket on non-match screens (`frontend/e2e/mock-api.ts:42`). The connection notice must show only after a connection was established and then lost. Otherwise screens that never connect would show it and change their Linux screenshot baselines.

## What We're NOT Doing

- **No ordering across different match ids.** A view with another match id is shown as it is today, which keeps rematch behaviour.
- **No change to `match-table.ts` structure.** No extraction of the queue (already a queued follow-up). Tests use only the DOM and the transport, never private fields.
- **No change to the time-driven endings, and no fix for the background-tab clock drift.** The drift is a separate follow-up, recorded in the archived Phase 1 change.
- **No retry of a move failed by a drop.** The player retries.
- **No screenshot test of the connection notice.** The e2e asserts behaviour and text.
- **No real-backend e2e.** The browser-side reconnect runs against the Playwright STOMP mock. The server side of heartbeats is covered by a backend test.

## Implementation Approach

1. Ship the version field first, with no behaviour change, so the red tests in later phases can build versioned views.
2. Then add red tests and their fixes, cheapest layer first:
   - table specs with the fake transport (queue, races A/B/C, the leak);
   - table specs with the real transport and a fake stompjs client (reconnect, `moveFailed`);
   - the notice and heartbeats;
   - one e2e.
3. Record the patterns last.

Each fix commit follows the same order as Phase 1: write the test, confirm it is red on the current code, then fix.

## Critical Implementation Details

- **State sequencing (version rule).**
  - **Where it applies:** at `onView` entry, and again when `whenIdle` drains the queue. The check at drain time is what fixes race C: the queued view was older than the answer accepted after it was queued.
  - **The pending answer:** it must still clear `pending`, its timer and the selection when it is older. It is simply not shown.
  - **What counts as accepted:**
    - every view actually shown, including one started as FX or a replay;
    - a resync answer.

    A view dropped as older is not accepted, and neither is one skipped as identical.
  - **A new match id resets the tracked version.**
- **Timing & lifecycle (connection notice).** The transport's connection state flips to "down" only after a successful CONNECT followed by a close. The first connect attempt and a refused session never show the notice.

## Phase 1: Version in match views

### Overview

Every match view the SPA receives carries the server entry version of the state it shows. There is no behaviour change.

### Changes Required:

#### 1. Backend view

**File**: `src/main/java/com/example/itcardbrawl/api/MatchView.java`, `src/main/java/com/example/itcardbrawl/api/MatchViewRenderer.java`

**Intent**: Add the entry version to the view, so the client can order views from any source.

**Contract**:
- `MatchView` gains `long version`, serialized as `version`, taken from `MatchOutcome.version()` by the renderer.
- The `MatchView.of(...)` overloads that tests use without an outcome take a version or default it to 0. Keep the existing callers compiling.
- `withRematch` keeps the version.

#### 2. SPA type and test data

**File**: `frontend/src/app/game/match.ts`; spec view builders (`frontend/src/app/match-table/match-table.spec.ts` and other specs that build `MatchView`); `frontend/e2e/fixtures/*.ts`

**Intent**: Mirror the field and give every hand-built view a version, so the compiler finds every fixture.

**Contract**: `MatchView.version: number` (required). The fixtures use 0 unless a test needs ordering.

### Success Criteria:

#### Automated Verification:

- A backend test asserts that the JSON `version` of a view grows after a move and equals the stored entry version: `./mvnw -B test -Dtest=MatchControllerTests,MatchMessagingTests`
- Backend tests pass: `./mvnw -B verify`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes, e2e fixtures included: `cd frontend && npm run build && npx tsc -p e2e/tsconfig.json`

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 2.

---

## Phase 2: Queue, playback and the stale-view rule

### Overview

Table specs that prove the risk #2 queue contract and the version rule. For each case, write it first and confirm it is red on the current code. Then fix `onView`/`whenIdle` and the `reloadAfterReplay` leak.

### Changes Required:

#### 1. Queue and freshness specs

**File**: `frontend/src/app/match-table/match-table.spec.ts`

**Intent**: Prove what the player sees, using the existing `FakeMatchTransport`, fake timers and DOM assertions. Every case asserts rendered state (turn, HP, board, enabled controls, countdown), never internal signals or call counts.

**Contract**: New cases. The ones expected red today are marked:
- Two or more views pushed during a replay are shown after it in arrival order, and each is rendered once. The controls are enabled at the end.
- A view pushed during the player's own FX (not a replay) is shown after the FX `done`.
- A resync (`loadMatch`) while views are queued drops them, and the resync view wins.
- **Race B (red):** a push arrives while a resync is awaited, then an older resync answer arrives. The push's board stays.
- **Race A (red):** an unsolicited older view arrives after a newer one while the table is idle. The newer board stays. When the table is busy, the queued older view is dropped at drain time.
- **Race C (red):** a view queued while a move is pending, then an answer with a higher version. The board ends on the answer.
  - Rename and update `:3195` to assert the new order.
  - Add the inverse: a queued view newer than the answer is still shown.
- An older pending answer still settles the move: the controls become enabled, and a later move can be sent.
- **Leak (red):**
  1. a replay starts while a resync is awaited;
  2. the replay is cut by `show()` (for example, a resign answer);
  3. a later replay finishes.

  No extra resync is requested (`transport.expectNoResync()`), and queued views survive.
- **Guard:** an identical view with a bumped version is ignored, keeping `:3255`'s fly-in behaviour.

#### 2. Fixes in the table

**File**: `frontend/src/app/match-table/match-table.ts`

**Intent**: Apply the version rule and stop the leak, with no restructuring.

**Contract**:
- Track the highest version accepted per match id.
- `onView` and the `whenIdle` drain ignore views strictly older than that version for the same match id. The pending answer still settles the move.
- `showIfChanged` compares the views without `version`.
- `stopReplay` resets `reloadAfterReplay`. If a resync was pending, the cut view replaces it, so no resync is owed.

### Success Criteria:

#### Automated Verification:

- Races A, B, C and the leak test were red before the fix. Record the failing assertions in the phase commit body.
- The table spec passes: `cd frontend && npx ng test --watch=false --include src/app/match-table/match-table.spec.ts`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- A deliberate break is caught. Temporarily remove the version check in the drain; race C goes red. Revert.

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 3.

---

## Phase 3: Reconnect through the real transport

### Overview

Prove the reconnect path end to end in the SPA, with only the network edges faked. That means the real `StompMatchTransport` and `HttpClient`, a fake stompjs client and `HttpTestingController`. Fix the leftover `moveFailed`.

### Changes Required:

#### 1. Shared fake stompjs client

**File**: `frontend/src/app/game/fake-stomp-client.ts` (new, test helper), `frontend/src/app/game/stomp-match-transport.spec.ts`

**Intent**: Lift `FakeStompClient` out of the transport spec, so table specs can drive a real transport. The transport spec keeps every test and assertion.

**Contract**: The same operations as today (`acceptConnect`, `refuseConnect`, `dropSocket`, `stompError`, `deliver`), plus a factory for `STOMP_CLIENT_FACTORY`. The transport spec's test names and count are unchanged.

#### 2. Table plus real-transport spec

**File**: `frontend/src/app/match-table/match-table-reconnect.spec.ts` (new)

**Intent**: Prove risk #5 without mocking the resync. The table is rendered with `MatchTransport` provided by the real `StompMatchTransport`.

**Contract**: Cases:
- connect, then drop, then reconnect: the transport sends `GET /api/matches/current`, the test flushes a changed server view, and the board shows it without a reload;
- reconnect GET in flight, a newer push delivered, then the older GET flushed: the newer board stays;
- reconnect GET flushed first, then a newer push: the push is shown;
- **red:** a move in flight at the drop fails (`moveFailed` shown); after the reconnect the resync shows the applied move, and the `moveFailed` notice is gone.

`httpTesting.verify()` runs in `afterEach` (`AGENTS.md:51`).

#### 3. Clear `moveFailed` on reconnect

**File**: `frontend/src/app/match-table/match-table.ts`, `frontend/src/app/game/match-transport.ts`, `frontend/src/app/game/stomp-match-transport.ts`, `frontend/src/app/game/fake-match-transport.ts`

**Intent**: A failure caused by the drop is cleared once the connection is back and the board is resynced.

**Contract**:
- `MatchTransport` exposes its connection state as a read-only signal, also used in Phase 4. `FakeMatchTransport` implements it, with a setter for tests.
- When the state goes from down to up, the table clears an error whose key is `moveFailed`. It leaves other errors alone.

### Success Criteria:

#### Automated Verification:

- The leftover-`moveFailed` case was red before the fix.
- The new spec passes: `cd frontend && npx ng test --watch=false --include src/app/match-table/match-table-reconnect.spec.ts`
- The transport spec keeps its test count: `cd frontend && npx ng test --watch=false --include src/app/game/stomp-match-transport.spec.ts`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- A deliberate break is caught. Temporarily make the transport emit an unversioned copy of the resync answer (version forced to the maximum); the "older GET after push" case goes red. Revert.

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 4.

---

## Phase 4: Connection notice and heartbeats

### Overview

Players see when the match connection is down. The server detects silent drops through heartbeats.

### Changes Required:

#### 1. Connection notice

**File**: `frontend/src/app/match-table/match-table.ts`, `frontend/src/app/match-table/match-table.html`, `frontend/src/app/i18n/messages.ts`, `frontend/src/app/i18n/pl.ts`, `frontend/src/app/i18n/en.ts`

**Intent**: While an established socket is down, show a `ui/notice` on the table explaining that the connection is being restored. Hide it on reconnect.

**Contract**:
- The notice reads the transport's connection state from Phase 3.
- It uses the existing `app-notice` (`kind` warning) and the tokens from `styles.css`, with no literal sizes or colours.
- A new i18n key, for example `table.reconnecting`, has text in both `pl.ts` and `en.ts`.
- It is shown only after a CONNECT succeeded and the socket then closed (see Critical Implementation Details).

#### 2. Notice specs

**File**: `frontend/src/app/match-table/match-table-reconnect.spec.ts`

**Intent**: Prove the notice's lifecycle through the real transport.

**Contract**: Cases:
- hidden before the first connect;
- hidden when the first connect is refused;
- shown after a drop;
- hidden after the reconnect.

The test stores `pl` and asserts the Polish text (`AGENTS.md:50`).

#### 3. Broker heartbeats

**File**: `src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java`

**Intent**: Have the simple broker negotiate heartbeats, so a half-open connection closes and the client reconnects.

**Contract**:
- `enableSimpleBroker("/queue")` gets `setHeartbeatValue` of 10 s each way and a `TaskScheduler` (a `ThreadPoolTaskScheduler` bean, named for this purpose).
- The stompjs client defaults (10 s) already match, so nothing changes in the SPA.

#### 4. Heartbeat test

**File**: `src/test/java/com/example/itcardbrawl/api/MatchMessagingTests.java` (or a new focused class using `ChannelStompClient`)

**Intent**: Prove that the CONNECT answer negotiates heartbeats when the client asks for them.

**Contract**: A CONNECT carrying `heart-beat:10000,10000` gets a CONNECT_ACK whose heartbeat is non-zero both ways. A CONNECT without the header stays at 0,0, so existing tests are unaffected.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Backend tests pass: `./mvnw -B verify`
- Production build passes: `cd frontend && npm run build`
- The visual suites are unchanged: `cd frontend && npm run e2e:linux` passes with no baseline updates

#### Manual Verification:

- Two browsers in one PvP match (`./mvnw spring-boot:run` + `npm start`). Stop the backend for ~5 s and start it again, or kill the socket in DevTools.
  - The notice appears and disappears after the reconnect.
  - The board matches the other player's without a reload.

**Implementation Note**: After automated verification passes, pause for human confirmation of the manual check before Phase 5.

---

## Phase 5: Socket-drop e2e

### Overview

One browser scenario proves the real stompjs reconnect and the browser close event, which no spec exercises.

### Changes Required:

#### 1. Mock that can drop and reconnect

**File**: `frontend/e2e/mock-match.ts`

**Intent**: Let a test close the mocked socket, accept the client's reconnect as a new STOMP session, and answer `GET /api/matches/current` with a different view per call.

**Contract**:
- The handle gains `drop()` (closes the current `WebSocketRoute`) and a way to wait for the next session to subscribe.
- `mockMatch` accepts a function or queue for the GET answer.
- Existing callers keep today's behaviour.

#### 2. Scenario

**File**: `frontend/e2e/match-socket.spec.ts`

**Intent**: Drop → notice visible → reconnect (the client's 1 s backoff on the page clock, or real time) → the board shows the changed server view without navigation → notice gone.

**Contract**:
- Assert behaviour and text only, with no screenshot.
- Work with the frozen page clock pattern from `pvp.spec.ts` (`page.clock.runFor` past the reconnect delay), or install no clock in this test. Document the choice in the test.

### Success Criteria:

#### Automated Verification:

- The new e2e passes: `cd frontend && npx playwright test e2e/match-socket.spec.ts`
- The scenario is stable: `cd frontend && npx playwright test e2e/match-socket.spec.ts --repeat-each=10`
- The full e2e and visual suites pass on Linux: `cd frontend && npm run e2e:linux`

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 6.

---

## Phase 6: Document the pattern

### Overview

Make the next table or transport test cheap to write, and close the record on F2.

### Changes Required:

#### 1. Test-plan cookbook

**File**: `context/foundation/test-plan.md`

**Intent**: Write three sections:
- **§6.2:** the table playback and queue pattern (fake transport, fake timers, versioned views, DOM assertions, the red-first list).
- **§6.3:** the reconnect pattern (the shared `FakeStompClient`, real transport with `HttpTestingController`, the e2e `drop()` mock).
- **§6.6:** a 2–3 line note on the surprises (F2 recorded as fixed but not, the version rule, heartbeats) and what Phase 3 of the test plan inherits.

**Contract**: Edit only §6.2, §6.3 and §6.6.

#### 2. Test stack and change notes

**File**: `context/foundation/test-stack.md`, `context/changes/testing-table-playback-queueing/change.md`

**Intent**:
- `test-stack.md`: record the STOMP socket mock (`routeWebSocket`, `drop()`, per-call GET).
- `change.md` Notes: record that archived F2 was marked fixed without code, and that this change fixes it.

**Contract**: `test-stack.md` gets an updated `updated:` date and a line in its e2e section. `change.md` changes only in Notes.

### Success Criteria:

#### Automated Verification:

- §6.2 and §6.3 no longer read "TBD": `grep -n "TBD — see §3 Phase 2" context/foundation/test-plan.md` returns nothing

#### Manual Verification:

- A reader can follow §6.2 alone to add a new queued-view test, and §6.3 alone to add a reconnect case

---

## Testing Strategy

### Unit Tests:

- Table specs (fake transport):
  - the queue (order, at most once, usable at the end);
  - races A, B and C;
  - the leak;
  - an older answer still settling the move;
  - the identical-view guard.
- Transport spec: unchanged on the shared `FakeStompClient`.
- Backend: the view version tracks the entry version; heartbeat negotiation.

### Integration Tests:

- Table plus real transport specs: reconnect resync, push and GET in both orders, `moveFailed` cleared, and the notice lifecycle.
- One Playwright socket-drop scenario.

### Manual Testing Steps:

1. Two browsers in one PvP match. Interrupt the socket (DevTools or a backend restart). The notice appears, then clears, and both boards agree without a reload.

## Performance Considerations

The version check is one numeric compare per view. Heartbeats add one small frame per 10 s per connection.

## Migration Notes

None. The version field is additive, the state is in memory, and old SPA bundles ignore the unknown field. Coordinate with `pvp-stats` if it adds view fields.

## References

- Research: `context/changes/testing-table-playback-queueing/research.md`
- Test plan: `context/foundation/test-plan.md` §2 risks #2 and #5, §3 Phase 2
- Archived F2: `context/archive/2026-12-03-pvp/reviews/impl-review.md:50-62`
- Server ordering: `context/archive/2026-12-04-testing-pvp-sync-contract/plan.md` (Phase 4)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Version in match views

#### Automated

- [x] 1.1 A backend test asserts that the JSON `version` of a view grows after a move and equals the stored entry version — 7d3b6a2
- [x] 1.2 Backend tests pass: `./mvnw -B verify` — 7d3b6a2
- [x] 1.3 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 7d3b6a2
- [x] 1.4 Production build passes, e2e fixtures included — 7d3b6a2

### Phase 2: Queue, playback and the stale-view rule

#### Automated

- [x] 2.1 Races A, B, C and the leak test were red before the fix — dc605a2
- [x] 2.2 The table spec passes — dc605a2
- [x] 2.3 Frontend tests pass: `cd frontend && npx ng test --watch=false` — dc605a2
- [x] 2.4 A deliberate break is caught (version check removed from the drain) — dc605a2

### Phase 3: Reconnect through the real transport

#### Automated

- [x] 3.1 The leftover-`moveFailed` case was red before the fix — 9a1fcb4
- [x] 3.2 The new reconnect spec passes — 9a1fcb4
- [x] 3.3 The transport spec keeps its test count — 9a1fcb4
- [x] 3.4 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 9a1fcb4
- [x] 3.5 A deliberate break is caught (unversioned resync answer) — 9a1fcb4

### Phase 4: Connection notice and heartbeats

#### Automated

- [x] 4.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 6bc28b3
- [x] 4.2 Backend tests pass: `./mvnw -B verify` — 6bc28b3
- [x] 4.3 Production build passes: `cd frontend && npm run build` — 6bc28b3
- [x] 4.4 The visual suites are unchanged — 6bc28b3

#### Manual

- [x] 4.5 Two browsers: interrupting the socket shows the notice, clears it on reconnect, and both boards agree without a reload — 6bc28b3

### Phase 5: Socket-drop e2e

#### Automated

- [x] 5.1 The new e2e passes — 84671c7
- [x] 5.2 The scenario is stable over 10 repeats — 84671c7
- [x] 5.3 The full e2e and visual suites pass on Linux — 84671c7

### Phase 6: Document the pattern

#### Automated

- [x] 6.1 §6.2 and §6.3 no longer read "TBD" — 0120968

#### Manual

- [x] 6.2 A reader can follow §6.2 and §6.3 alone to add a new queued-view or reconnect test — 0120968
