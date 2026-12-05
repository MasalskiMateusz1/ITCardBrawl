<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Match-Table Playback, Queueing and Reconnect (test-plan Phase 2)

- **Plan**: context/changes/testing-table-playback-queueing/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6
- **Date**: 2026-12-04
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success criteria re-run during the review:
- `./mvnw -B verify`: exit 0.
- `npx ng test --watch=false`: 421/421 pass.
- `npm run build` and `tsc -p e2e/tsconfig.json`: ok.
- `npm run e2e:linux` (Docker) was not re-run. It passed at Phase 5 (84671c7).

All Manual rows (4.5, 6.2) were confirmed by the user.

Plan drift: two deviations, both documented in commit bodies (6bc28b3) and both justified:
- The heartbeat scheduler is private, not a bean. As a bean it took over Boot's STOMP channel executors.
- The "CONNECT without header stays 0,0" assertion was dropped, because Spring 7 always offers heartbeats on CONNECT_ACK.

## Findings

### F1 — Stale resync answer leaves `awaitingResync` stuck

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/match-table.ts:1499-1503
- **Detail**:
  - In `onView`, the `isStale` return comes before the `requestId === null && awaitingResync` branch.
  - The trigger is a `loadMatch()` (from a language change, `moveTimedOut`, or a STALE/NOT_FOUND error) while the table is idle. The player then sends a move, and its answer (v N+1) is shown before the GET answer (v N). The GET answer is dropped as stale, and `awaitingResync` stays `true`.
  - **Effect 1:** the next unsolicited push is taken as the resync answer. It is shown at once even while `busy()`, which cuts a playback or FX.
  - **Effect 2:** the next replay start sets `reloadAfterReplay`, which sends an extra GET.
  - Before this change the old answer rolled the board back, so this is a smaller bug in its place. No spec covers "move answer beats the resync GET".
- **Fix**: When a stale view has `requestId === null` and `awaitingResync` is set, clear `awaitingResync` (and `error`, as the resync branch does) before returning: a newer state is already shown. Add a red-first spec: move answer v12 shown, then resync answer v11, then a push during a playback is queued, not shown.
  - Strength: Restores the resync bookkeeping without weakening the version rule. It is a few lines in the branch that already exists.
  - Tradeoff: A non-resync push with `requestId === null` that is stale would also clear the flag. That is harmless, because a newer view than the awaited one is already on the table.
  - Confidence: HIGH — confirmed by reading `onView` at HEAD; both reviewers found it independently.
  - Blind spot: The language-change path loses its refetched (localised) view. The newer move answer is in the new language anyway, since the server renders per request.
- **Decision**: FIXED — stale resync answer now ends the awaited resync (`match-table.ts` onView); red-first spec "ends an awaited resync when its answer is older than a move answer shown meanwhile" (was red: push cut the FX)

### F2 — Heartbeats may drop background tabs (setInterval ticker)

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java:56-57; frontend/src/app/game/stomp-match-transport.ts (client config, no `heartbeatStrategy`)
- **Detail**:
  - The broker now negotiates 10 s/10 s and closes a session after 3 × 10 s with no inbound frame.
  - stompjs defaults to `TickerStrategy.Interval` (`setInterval`). Its own docs recommend the Worker ticker in browsers to cut background-tab disconnects.
  - Chrome's intensive throttling of tabs hidden for more than 5 minutes runs chained timers about once per minute. A PvP player who tabs away could be dropped and reconnected repeatedly, then see a resync and the notice on return.
  - Not confirmed at runtime.
- **Fix A ⭐ Recommended**: Set `heartbeatStrategy: TickerStrategy.Worker` in the stompjs client config.
  - Strength: The upstream-recommended setting. It is a one-line client change, and the server stays strict, so half-open sockets are still detected quickly.
  - Tradeoff: Worker creation via a Blob URL could be blocked by a strict CSP. stompjs falls back to Interval when `Worker` is unavailable.
  - Confidence: MED — documented by stompjs; the throttling behaviour is from Chrome docs, not measured here.
  - Blind spot: The production CSP (`worker-src`/`blob:`) was not checked.
- **Fix B**: Raise the client→server heartbeat tolerance on the server (e.g. `setHeartbeatValue({10000, 30000})`), so the client sends every 30 s and the server waits 90 s.
  - Strength: Server-only, with no browser dependency.
  - Tradeoff: Silent drops are detected more slowly, and a fully throttled tab can still miss 90 s.
  - Confidence: MED — reduces but may not eliminate drops.
  - Blind spot: The exact Chrome throttling cadence for WebSocket-holding tabs.
- **Decision**: FIXED via Fix A — `heartbeatStrategy: TickerStrategy.Worker` in `stomp-match-transport.ts`; red-first transport spec "times its heartbeats in a worker, so a background tab keeps beating". No CSP found in the repo that would block blob workers; the hidden-tab behaviour itself is still unverified at runtime

### F3 — Socket-drop e2e has a real-time race

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/e2e/match-socket.spec.ts:72-80
- **Detail**:
  - `served = movedOn` is set only after the notice is visible, with a real 1 s reconnect backoff.
  - On a slow CI runner the reconnect GET can be served `midGame` before that line. The test would then time out waiting for "Tura 7", and `retries: 2` would mask it.
  - Nothing fetches between the drop and the reconnect (no probe once STOMP was connected).
- **Fix**: Set `served = movedOn` before `socket.drop()`, and drop the interim "Tura 5" assertion (or keep it as a check that the board was not reloaded before the resync).
- **Decision**: FIXED — `served = movedOn` set before `socket.drop()`, interim "Tura 5" check removed; `match-socket.spec.ts --repeat-each=5` green (20/20)

### F4 — A cut playback also drops an owed language refetch

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/match-table.ts:607-608, stopReplay
- **Detail**:
  - The language effect sets the same `reloadAfterReplay` flag that `stopReplay` now clears.
  - When a playback is cut after a language switch made during it, the table keeps the old-language view until the next push.
  - This is already noted as a follow-up in the dc605a2 body.
- **Fix**: Track it as a follow-up (separate flag for the language refetch), or accept the risk.
- **Decision**: FIXED — `reloadAfterReplay` split into `resyncAfterReplay` (dropped by `stopReplay`) and `languageReloadOwed` (kept; `show()` refetches when a view cuts the playback, `finishReplay` when it ends); red-first spec "still refetches for a language changed during a playback that is cut short" (was red: no GET after the resign answer)

### F5 — Plan text out of date for Phase 4

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/changes/testing-table-playback-queueing/plan.md (Phase 4 §3/§4)
- **Detail**: The plan says "a `ThreadPoolTaskScheduler` bean" and "a CONNECT without the header stays at 0,0". Both deviated, with reasons in 6bc28b3.
- **Fix**: Leave the phase blocks as they are (read-only during implementation). If the archive should be self-explanatory, add a one-line note to `change.md` Notes.
- **Decision**: FIXED — plan.md left as written; `change.md` Notes record both Phase 4 deviations and point to 6bc28b3

### F6 — Private heartbeat scheduler instead of Spring's `messageBrokerTaskScheduler`

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java:36-41, 63-75
- **Detail**:
  - The lifecycle is correct (initialised, daemon, `destroy()` shuts it down).
  - However, `AbstractMessageBrokerConfiguration` already registers a lifecycle-managed `messageBrokerTaskScheduler` bean. Spring's reference heartbeat example injects it with `@Lazy`, and `SchedulingConfig`'s javadoc points at it too.
  - Reusing it adds no new bean, so it would not trigger the executor takeover that 6bc28b3 avoided.
- **Fix**: Inject `@Lazy @Qualifier("messageBrokerTaskScheduler") TaskScheduler` and drop the private pool and `DisposableBean`. Otherwise, correct the comment to say why that bean is not used.
- **Decision**: FIXED — `WebSocketConfig` injects `@Lazy @Qualifier("messageBrokerTaskScheduler") TaskScheduler`; private pool and `DisposableBean` removed. `./mvnw -B verify` green (462 tests, `PvpPublishOrderTests` and `MatchMessagingTests` heartbeat negotiation included)

### F7 — No test sends a HEARTBEAT frame through the secured inbound channel

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/test/java/com/example/itcardbrawl/api/MatchMessagingTests.java:156-166
- **Detail**:
  - Only the negotiation is tested.
  - Client heartbeats reach `WebSocketSecurityConfig`, which ends in `.anyMessage().denyAll()`. They pass today through `nullDestMatcher().authenticated()`.
  - A future rule change could close every session about 10 s after connecting. The e2e mock uses `heart-beat:0,0`, so nothing would catch it.
- **Fix**: Add a test that sends a `SimpMessageType.HEARTBEAT` message via `ChannelStompClient` after CONNECT and asserts it is accepted and the session stays open.
- **Decision**: FIXED — `ChannelStompClient.heartbeat()` plus `MatchMessagingTests.clientHeartbeatPassesTheSecuredInboundChannelAndTheSessionStaysOpen`; deliberate break (`simpTypeMatchers(HEARTBEAT).denyAll()` ahead of `nullDestMatcher`) turns it red at the heartbeat assertion

### F8 — `showIfChanged` does not record the newer version it skips

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/match-table.ts:1516-1525
- **Detail**:
  - A view that differs only by `version` is skipped without `accept()`, so `accepted.version` lags the server.
  - The practical impact is low (same version means same state), but the stale filter is looser than its comment says.
  - The plan says "identical views are not accepted", so this follows the plan. The finding is about the plan's rule.
- **Fix**: Call `this.accept(view)` in the `same` branch, or keep it as planned.
- **Decision**: FIXED — the `same` branch calls `accept(view)`; red-first spec "counts a skipped repeat of the board as seen, so a view older than it is ignored" (was red: v11 rolled the board back after a skipped v12)
