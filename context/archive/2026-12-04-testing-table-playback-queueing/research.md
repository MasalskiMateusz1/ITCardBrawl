---
date: 2026-12-04T14:20:07+01:00
researcher: Claude (Opus 5.5) for Mateusz Masalski
git_commit: 7bf7afca68b6b1103020355868b6cdf80a97375b
branch: ui-remaining-screens
repository: ITCardBrawl
topic: "Match-table playback, queueing and reconnect: ground test-plan Phase 2 (risks #2, #5)"
tags: [research, frontend, match-table, playback, queue, stomp, reconnect, resync, testing]
status: complete
last_updated: 2026-12-04
last_updated_by: Claude (Opus 5.5)
---

# Research: Match-table playback, queueing and reconnect (test-plan Phase 2)

**Date**: 2026-12-04T14:20:07+01:00
**Researcher**: Claude (Opus 5.5) for Mateusz Masalski
**Git Commit**: 7bf7afca68b6b1103020355868b6cdf80a97375b
**Branch**: ui-remaining-screens
**Repository**: ITCardBrawl

All line anchors below are against this commit. `match-table.ts` means `frontend/src/app/match-table/match-table.ts`. Its last change is `0774cda` (pvp p7).

## Research Question

This research grounds rollout Phase 2 of `context/foundation/test-plan.md` (seed in `change.md` Notes). The plan's guidance is verified here, not accepted as given.

- **Risk #2:** a view that arrives during a replay or FX is lost, applied out of order, or leaves the table stuck busy.
  - **Prove:** every such view is shown after the playback, in arrival order, exactly once, and the table always returns to a usable state.
  - **Challenge:** "a green playback test means queued views are handled".
  - **Avoid:** asserting internal signals or call counts.
- **Risk #5:** after a socket drop, the table does not resync without a page reload.
  - **Prove:** it resyncs with no reload, and a stale answer cannot overwrite a newer view.
  - **Challenge:** "the mocked socket in e2e proves reconnect works".
  - **Avoid:** mocking the resync itself.

## Summary

1. **One dispatcher, four branches.** Every view reaches the table through `transport.views` (`match-table.ts:579`) and `onView` (`match-table.ts:1461-1478`), which checks in this order:
   - the pending move's answer is shown at once;
   - a `null`-requestId view while `awaitingResync` is shown at once;
   - anything else is queued if `busy()`;
   - otherwise it is shown if its JSON differs from the current match.

   `busy()` is `pending() || replaying() || fx.playing()` (`match-table.ts:1431-1433`). `whenIdle()` drains the queue FIFO while not busy (`match-table.ts:1548-1553`). `loadMatch()` empties the queue, sets `awaitingResync` and resyncs (`match-table.ts:1781-1785`).

2. **Risk #2 is real, and existing tests cover only the simplest case.** The only queue-during-playback test uses one view (`match-table.spec.ts:3163`). No test covers several queued views, a view during the player's own FX, or a resync that drops the queue while busy. The code review found three concrete faults, each to be confirmed by a red test:
   - **(a) Leaked `reloadAfterReplay`, which can lose queued views.** A replay that starts while a resync is awaited turns the resync into `reloadAfterReplay = true` (`match-table.ts:1605-1608`). The flag is consumed only in `finishReplay` (`match-table.ts:1639-1642`); `stopReplay()` does not reset it (`match-table.ts:1690-1697`). A `show()` that cuts the replay (a resign answer, a resync view) leaves the flag set. The next replay's end then runs a stray `loadMatch()`, which drops whatever is queued (`match-table.ts:1782`). Observed in code; the effect at runtime is inferred.
   - **(b) An older view can be shown after the pending answer.** A view queued while `pending` is drained after the answer (`match-table.ts:1468`, `:1473`). The server sends pushes to one side in commit order (Phase 1), and the answer is itself a push, so the queued view is older and the board can step back.
     - spec:3195 asserts this ordering for a foreign requestId.
     - Reachable at least with two tabs of one player: tab B's move reaches tab A with a foreign `requestId` while A's own move is pending, and A's answer is newer (inferred path).
   - **(c) No retry drains the queue if FX outlast the replay.** Replay-step FX have no `done` (`match-table.ts:1618-1621`), so draining relies on `finishReplay`. If the last step's FX outlast `step.fxMs`, `whenIdle` sees `fx.playing` and nothing retries. The server contract `fxMs >= Σ durations` (archived `2026-11-28-event-card-visuals/plan.md:229-230`) prevents this today. This is a regression guard, not a live bug.

3. **Risk #5: reconnect resyncs, but a stale answer can overwrite a newer view. Archived PvP review F2 claims a fix that is not in the code.**
   - **What works:** `StompMatchTransport` reconnects with 1 s to 10 s exponential backoff (`stomp-match-transport.ts:58-60`, `:157-171`). It resubscribes and calls `resync()` (`GET /api/matches/current`) after every connect (`:183-200`).
   - **Why it is ambiguous:** the resync answer is emitted as `{requestId: null, view}` (`:133`), the same shape as a push (`:208-215`). `MatchView` has no version (`frontend/src/app/game/match.ts:442-455`), and HTTP answers are outside the server's push ordering.
   - **The race:** a push can clear `awaitingResync` (`match-table.ts:1469-1472`). The later GET answer, possibly older, then passes `showIfChanged` and rolls the board back. The same happens with a transport-initiated resync, which the table never awaited.
   - **F2:** archived `context/archive/2026-12-03-pvp/reviews/impl-review.md:50-62` says "FIXED locally. HTTP snapshots are tagged at the transport boundary…". No such code exists. `git log --all -S snapshot -- frontend/src/app/game` is empty, and the review commit touched only the `.md`.
   - **Already observed:** the race made an e2e flaky, and the test was worked around instead of fixed (`frontend/e2e/pvp.spec.ts:258-262`; commit `2be6e4e`, "Flaky in 2 of 8 runs").

4. **"The mocked socket in e2e proves reconnect works" is false today: no test drops the socket and checks the table.** The e2e STOMP mock (`frontend/e2e/mock-match.ts:62-124`) cannot close or drop the socket, and it serves one fixed GET answer (`:56`).
   - `FakeMatchTransport` (`frontend/src/app/game/fake-match-transport.ts`) has no socket and no transport-initiated resync.
   - Reconnect is tested only at the transport level (`stomp-match-transport.spec.ts:211`, `:231`, `:351`, `:398`), against a fake stompjs client, never through the table.
   - Manual check 4.8 (socket kill) is unchecked in the archived plan on this branch (`context/archive/2026-12-03-pvp/plan.md:946`); it was flipped only on branch `pvp` (`0393c51`). It would not exercise the ordering race anyway.

5. **Cheapest layers (verified):**
   - **#2:** table component specs with `FakeMatchTransport` and `vi.useFakeTimers()`, asserting rendered DOM. This is the existing pattern (`match-table.spec.ts:3003-3007`, `:303-309`).
   - **#5 ordering:** a spec that wires the **real** `StompMatchTransport` (fake stompjs via `STOMP_CLIENT_FACTORY`, real `HttpClient` via `HttpTestingController`) into the real table. Only the network edges are faked; the resync itself is not mocked.
   - **#5 e2e:** one Playwright scenario. It needs the mock to drop the socket (`WebSocketRoute.close()`), accept the reconnect, and serve a GET answer that changes per call. The reconnect waits 1 s of real or page-clock time, which collides with the frozen page clock used in `pvp.spec.ts`.

## Detailed Findings

### Entry path and dispatcher

- Views and errors: `transport.views` subscribed at `match-table.ts:579`, `transport.errors` at `:580`.
  - The language effect (`:584-597`) shows the new-match start response or calls `loadMatch()`.
- `onView` (`match-table.ts:1461-1478`), branches in order:
  1. The pending move's own `requestId`: `forgetPendingMove`, `clearSelection`, `show(view, rects)`, `pending=false`, `whenIdle()`.
  2. `requestId === null && awaitingResync`: `show(view)` at once, which cuts any running FX. It also clears the flag and the error.
  3. `busy()`: `queuedViews.push(view)`.
  4. Otherwise: `showIfChanged(view)`, which skips the view if its JSON equals the current match (`:1484-1488`).
- `show()` (`match-table.ts:1567-1628`) always runs `stopReplay()` and `fx.cancel()` first. It then takes one of three paths:
  - no actions: set the match at once;
  - actions: `fx.play` with `done → whenIdle`;
  - a replay of two or more steps: a `setTimeout(step.fxMs)` chain ending in `finishReplay`.

  A one-step replay is not played back (`steps.length <= 1`, `:1572`).

### Busy state (risk #2: never stuck)

| Flag | Set | Cleared | Can it stay set? |
|---|---|---|---|
| `pending` | `move()` `match-table.ts:1447`, with a 10 s timer (`:73`, `:1452`) | matching answer `:1467`, matching error `:1521`, timeout `:1532`, destroy `:629` | No: bounded by `MOVE_TIMEOUT_MS = 10_000` on the inspected paths |
| `replaying` | `:1609` | `finishReplay` `:1637`, `stopReplay` `:1695` (every `show()`, destroy `:627`) | Only if `fx.play`/`setMatch` throws inside `playStep` before the timer at `:1622` (inference) |
| `fx.playing` | `fx/fx-player.ts:190` | end timer at Σ `durationMs` (`:209-212`), `cancel()` `:216`, next `play()` `:181`, destroy | No, on the inspected paths |

- Related flags:
  - `awaitingResync`:
    - set at `:1783`;
    - cleared at `:1470`, at `:1605-1608` (converted into `reloadAfterReplay`) and at `:1792`.
  - `reloadAfterReplay`:
    - set at `:592` and `:1607`;
    - consumed only at `:1639`.
  - `endTurnWhenIdle`:
    - set in `timeUp` (`:1749`);
    - consumed in `endTurnIfTimeUp` (`:1755`);
    - reset at `:1766`, `:1509` and `:1533`.
- Controls bound to `busy()`: `match-table.html` lines 131, 171, 182, 220, 272, 335, 379 and 441. Resign is disabled only by `pending()` (html `:400`).

### The queue (risk #2: order, exactly once, never lost)

- `queuedViews: MatchView[]` (`match-table.ts:549`) is a FIFO in arrival order. Branch 3 of `onView` puts these into it:
  - `null`-requestId views (while no resync is awaited);
  - views with a foreign requestId.
- The drain is `whenIdle()` (`:1548-1553`). It is called from four places:
  - a matching answer (`:1468`);
  - a matching error (`:1522`);
  - an actions view's FX `done` (`:1595`);
  - `finishReplay` (`:1643`).

  A drained view that starts FX or a replay stops the loop, and its own completion resumes it.
- Dedup is only against the shown match (JSON compare). There is no sequence or version, so "exactly once" holds as "shown at most once". A view is also skipped when equal to the shown match and dropped by `loadMatch()` (`:1782`).
- Timing:
  - Replay steps last `step.fxMs` each (`:1622-1625`).
  - FX: `apply` runs at the first impact and `done` at the total (`fx/fx-player.ts:180-213`).
  - The view-level `MatchView.fxMs` is not read by the table.
  - The countdown (`setInterval` 1000 ms, `:1731-1740`) stops when a replay starts (`:1602`) and starts in `finishReplay` (`:1636`).

### Transport, reconnect and resync (risk #5)

- **Client config:** `stomp-match-transport.ts:58-60`, `:157-171`:
  - `reconnectDelay` 1 s, `maxReconnectDelay` 10 s, EXPONENTIAL;
  - `onStompError → failInFlight`;
  - `onWebSocketClose → onSocketClosed`.
- **Heartbeats:** the client uses stompjs defaults. The server's simple broker has no heartbeat or TaskScheduler (`src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java:39`). The worker inferred, without checking on the wire, that heartbeats are negotiated off. A half-open connection would then be caught only by the 10 s move timeout, and only while a move is in flight.
- **On close** (`:230-235`):
  - moves in flight fail with `FAILED`;
  - a session probe (`GET /api/me`) runs only if CONNECTED was never reached (`:241-252`), and a 401 stops retrying.
- **On (re)connect** (`:183-200`): it resubscribes to `/user/queue/match` and `/user/queue/errors`, then calls `resync()`. A resync already in flight is repeated after it lands (`resyncAgain`, `:195-197`, `:202-206`).
- **`resync()`** (`:127-141`) cancels only an earlier resync and emits `{requestId: null, view}` (`:133`). Contract: `match-transport.ts:10-14`, `match.ts:473-476`.
- **The table learns nothing about the connection:** there is no connection-state UI and no i18n key (grep of `messages.ts`, `en.ts`, `match-table.html` for offline/reconnect/connection found nothing). A reconnect resync comes in as an unsolicited view (branches 3 and 4 of `onView`). It does not drop the queue. spec `:3255-3266` relies on this for the identical-view case.
- **Move in flight at the drop:**
  - `FAILED` sets `error = 'moveFailed'` and clears `pending` (`match-table.ts:1491-1523`), so the board is not stuck.
  - The server may have applied the move anyway. The reconnect resync then shows it, and the `moveFailed` text stays: only branch 2 clears `error`.
  - An owed end-turn is not dropped on `FAILED`, so it is resent into a down socket (minor, inferred).
- **Backend:** `GET /current` is at `src/main/java/com/example/itcardbrawl/api/MatchController.java:92-99`. It may end an expired turn and return replay steps, a deliberate side effect.

### Races to drive red

1. **Race A, the reconnect resync answer arrives after a newer push:**
   1. the transport sends the GET;
   2. the other player's push arrives and is shown;
   3. the older GET answer arrives, is unequal, and is shown. The board rolls back.

   When the table is busy, both are queued and drained in arrival order, with the same result.
2. **Race B, the table's own resync (after STALE, NOT_FOUND, timeout or a language change):**
   1. a push arrives while `awaitingResync`, is taken as the resync answer and clears the flag (`:1469-1472`);
   2. the real GET answer later takes branch 3 or 4, and if it is older it overwrites the push.

   This is archived F2's scenario.
3. **Race C, an older queued view shown after the pending answer:** Summary 2(b).
4. **Lost queue through the leaked `reloadAfterReplay`:** Summary 2(a).

### Existing tests

- **`match-table.spec.ts`:**
  - Setup: `FakeMatchTransport` and `vi.useFakeTimers()` with `advanceTimersByTime`, after `renderBoardThenFakeClock` (`:3003-3007`). `afterEach` restores real timers, clears `localStorage`, then runs `transport.verify()` and `httpTesting.verify()` (`:303-309`). Assertions are on rendered DOM.
  - Relevant tests:
    - `:3029` steps shown one by one;
    - `:3163` one view during playback, shown after it;
    - `:3195` settles only on its own requestId, with a foreign view queued and shown after the answer;
    - `:3242` and `:3255` unsolicited views when idle, and an identical one ignored;
    - `:3268` 10 s timeout, then a resync, and a late error ignored;
    - `:2212` a resync cuts the FX;
    - `:3114` a language change during playback resyncs after it;
    - `:576` rapid resyncs, only the last renders.
- **`stomp-match-transport.spec.ts`** (`FakeStompClient` with `acceptConnect`/`refuseConnect`/`dropSocket`/`stompError`/`deliver`, plus `HttpTestingController`):
  - `:179` backoff configuration;
  - `:211` resync after every (re)connect;
  - `:231` a resync in flight at connect;
  - `:351` and `:366` moves fail on a drop or ERROR frame;
  - `:398` a newer resync cancels the older;
  - `:419`, `:437` and `:453` session probes;
  - `:462` disconnect and reopen.

  No test sends a push during a reconnect resync, in either order.
- **e2e:**
  - `match-socket.spec.ts:8` covers one SEND and its answer.
  - `pvp.spec.ts` covers `:140`, `:177`, `:212`, `:247` and `:275`, with the race workaround at `:258-262`.
  - All of them use `mockMatch` (HTTP via `page.route` with one fixed view; socket via `page.routeWebSocket` with `heart-beat:0,0`; no close or drop).

### Test infrastructure constraints

- `angular.json:71-72` uses `@angular/build:unit-test` with no vitest config. Run one spec with `npx ng test --watch=false --include src/app/<path>.spec.ts` (`AGENTS.md:49`).
- jsdom reports `en-US`; Polish assertions need `LANGUAGE_STORAGE_KEY` set first (`AGENTS.md:50`). HTTP specs call `httpTesting.verify()` (`AGENTS.md:51`).
- Screenshot baselines are Linux-only (`AGENTS.md:42`), so a socket-drop e2e should assert behaviour, not screenshots.
- Playwright (`playwright.config.ts`): in CI, retries 2 and 1 worker; `trace: on-first-retry`.
- `context/foundation/test-stack.md` is dated 2026-11-23 and does not mention the socket mock.

## Code References

- `frontend/src/app/match-table/match-table.ts:1461-1478`: the `onView` dispatcher, where the resync and push ambiguity lives (`:1469`).
- `frontend/src/app/match-table/match-table.ts:1431-1433`: `busy()`.
- `frontend/src/app/match-table/match-table.ts:1548-1553`: `whenIdle()` drain.
- `frontend/src/app/match-table/match-table.ts:1567-1628`: `show()`; replay start and resync conversion at `:1603-1608`.
- `frontend/src/app/match-table/match-table.ts:1634-1644`: `finishReplay`, the only consumer of `reloadAfterReplay`.
- `frontend/src/app/match-table/match-table.ts:1690-1697`: `stopReplay`, which does not reset `reloadAfterReplay`.
- `frontend/src/app/match-table/match-table.ts:1781-1785`: `loadMatch()` drops the queue.
- `frontend/src/app/game/stomp-match-transport.ts:127-141`, `:183-206`, `:208-215`, `:230-265`: resync, onConnect, push, close and failInFlight.
- `frontend/src/app/game/fake-match-transport.ts:29-39`, `:131-134`: fake resync is `emit(view)` with a null requestId.
- `frontend/src/app/game/match.ts:442-455`: `MatchView` (no version field).
- `frontend/e2e/mock-match.ts:50-124`: e2e HTTP and STOMP mock.
- `frontend/e2e/pvp.spec.ts:258-262`: race workaround.

## Architecture Insights

- **One stream for answers, pushes and resyncs.** Ordering correctness rests on `requestId` plus `awaitingResync`. A resync and a push cannot be told apart, and the client has no freshness signal. On the server, Phase 1 ordered pushes per side (`MatchUpdates.java:146-155`) but deliberately left HTTP unordered (archived `testing-pvp-sync-contract/reviews/impl-review.md` F4, SKIPPED).
- **Possible freshness signals:**
  - a server entry version exposed in the view;
  - transport-level tagging, as F2 described: invalidate an outstanding snapshot when a push arrives, then re-read.

  Which one to use is a design choice for `/10x-plan`. Both fall outside a pure test phase, but F2 shows a local fix was intended.
- **`match-table.ts` has 1,923 lines.** Splitting it out is an earlier queued follow-up (`context/archive/2026-11-22-prod-ui/follow-ups/review-fixes.md:13-14`). Tests should drive the public surface (DOM plus transport), not private fields.

## Historical Context (from prior changes)

- `context/archive/2026-12-03-pvp/plan.md:126-130` and `:383-391`: the queue contract. A view with no or a foreign `requestId` is queued behind replay or FX, and the pending state clears only on its own `requestId`. Supported by the code (`match-table.ts:1461-1478`).
- `context/archive/2026-12-03-pvp/plan.md:451`: reconnect backoff from 1 s to 10 s, with a resync after every (re)connect. Supported (`stomp-match-transport.ts:58-60`, `:183-200`).
- `context/archive/2026-12-03-pvp/reviews/impl-review.md:50-62`, F2:
  - The bug description is supported (`match-table.ts:1469`).
  - The decision "FIXED locally… Regression tests cover both delivery orders" is **contradicted**: no snapshot tagging and no such regression test exists on this branch or in `git log --all -S snapshot`.
- `context/archive/2026-12-03-pvp/plan.md:946`: manual check 4.8 is unchecked on this branch, checked only on branch `pvp` (`0393c51`). Partial.
- `context/archive/2026-11-28-event-card-visuals/plan.md:229-230`, `:106`: a step's `fxMs` is `max(REPLAY_STEP, Σ durations)`, and the SPA adds no padding. This guards fault (c).
- `context/archive/2026-12-04-testing-pvp-sync-contract/plan.md:52`: the SPA's playback, queueing and resync are deferred to this phase.

## Related Research

- `context/archive/2026-12-04-testing-pvp-sync-contract/research.md`: server-side push ordering. `:108`: "Within one turn, a client cannot detect an out-of-order view from the view alone."
- `context/archive/2026-12-03-pvp/research.md`: the original PvP transport research.

## Open Questions

1. **Scope of fixes.** Races A and B (and F2) are real bugs, not only missing tests. Should this phase fix them locally, the way Phase 1 fixed the publish race? If yes, which freshness mechanism: transport-level snapshot invalidation (no API change) or a view version (API change, which the Phase 1 plan ruled out for itself)?
2. **How to drive race C.** Two tabs of one player are the clearest reachable path. Should the plan treat it as a bug to fix, or document it as accepted? Note that spec `:3195` currently asserts the ordering.
3. **e2e budget.** A socket-drop e2e needs the mock extended (close, reconnect, per-call GET answers) and a decision on the page clock during the 1 s reconnect delay. Is one e2e worth that, or is the real-transport table spec enough, with the e2e limited to "drop, reconnect, board updates without reload"?
4. **Half-open detection.** Heartbeats are probably off on the server. Out of scope for a test phase? Worth noting in test-plan §6.6.
5. **`moveFailed` after a drop.** A move the server actually applied still shows "Could not make the move" after the reconnect resync. Fix here, or record?
