<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: PvP Sync Contract (test-plan Phase 1)

- **Plan**: context/changes/testing-pvp-sync-contract/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5
- **Date**: 2026-12-04
- **Verdict**: REJECTED
- **Findings**: 1 critical, 1 warning, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | FAIL |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Success criteria re-run on 2026-12-04: `./mvnw -B verify` passes (441 tests). `PvpSyncContractTests` passes when run alone. No `class Client` remains in the messaging tests. The "TBD" grep returns nothing. `@Test` counts are unchanged versus 540d031: 36 and 8. Phase 4's ten-run stability check and deliberate-break check were run at commit time (adb1da1). All manual rows are confirmed by the user.

## Findings

### F1 — Lock-order inversion between MatchUpdates and RematchService can deadlock

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/api/MatchUpdates.java:63, :87; src/main/java/com/example/itcardbrawl/api/MatchViewRenderer.java:40; src/main/java/com/example/itcardbrawl/game/RematchService.java:47, :56, :84
- **Detail**: Two paths take the same two locks in opposite orders. If they meet, both threads wait for each other forever.
  - **Rematch path:** `RematchService` takes `synchronized (matches)` (lock A, which is the `MatchService` monitor). While holding it, it fires `Changed(X)`. That event is handled synchronously by `MatchUpdates.changed`, which takes the per-match lock B(X). The same path runs for an offer, a cancel, `started` → `left` (when a new match starts), and the sweeper's `expire`.
  - **Publish path:** `MatchUpdates.moved`/`changed` hold B(X) while calling `renderer.render`. For a finished match, `render` calls `rematches.view`, which takes A.
  - **How it happens:** a resign, a finishing move or a finishing timeout publishes under B(X). After the first side's push goes out, that player offers a rematch, or anyone starts a new match, while the second side's view is still being rendered.
  - **What freezes:** A stays held for good, so every later `start`/`startPvp`, rematch call and render of a finished match blocks, and so does the sweeper if it is involved. The window is short, but the lock inversion is new in this change (adb1da1).
- **Fix A ⭐ Recommended**: In `MatchUpdates`, render outside the per-match lock. Hold the lock only for the version check, `publisher.publish` and recording the version. For an outdated mover push, render the stored state outside the lock, then re-check before sending.
  - Strength: B never wraps a call that takes A, so the inversion is gone wherever A is taken. `RematchService`'s ordering of offer events stays as it is.
  - Tradeoff: some views are rendered and then thrown away when they turn out outdated. `moved` becomes two steps: render, then lock, check and publish.
  - Confidence: MED — rendering is pure apart from `rematches.view`, and the version check still decides what goes out.
  - Blind spot: whether a rematch view rendered outside the lock can be stale against an equal-version re-publish (two offer changes racing). It needs a test that holds a finishing publish on a latch while an offer comes in.
- **Fix B**: Have `RematchService` fire `Changed` after leaving `synchronized (matches)`, e.g. collect the events inside the lock and publish them afterwards.
  - Strength: A is never held while B is taken; a small change in one class.
  - Tradeoff: two offer changes on one match could then publish in reverse order. Both carry the same entry version, so the guard would not catch it, and a player could see a stale rematch state.
  - Confidence: MED — every exit path of `offer`, `cancel`, `started` and `expire` needs the deferred publish.
  - Blind spot: whether any caller relies on `Changed` being handled before the `RematchService` method returns.
- **Decision**: FIXED (Fix A). `MatchUpdates` now renders every view before it takes the per-match lock. The lock covers only the version check, the publish and recording the version. An outdated mover answer is rendered outside the lock and checked again. The new `PvpRematchLockOrderTests` holds the first resign push at the publisher while the other player offers a rematch.
  - Before the fix: the test was red, and a `jstack` dump showed the deadlock cycle `rematch-offer` ↔ `clientInboundChannel`.
  - After the fix: `./mvnw -B verify` passes (442 tests), and the two concurrency classes passed 10 runs in a row.
  - Remaining, not a regression versus 540d031: a rematch change with the same version can still overtake a finished view that was rendered before it.

### F2 — Race test collects the mover's requestId push only within the 500 ms silence window

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/test/java/com/example/itcardbrawl/api/PvpPublishOrderTests.java:196, :212
- **Detail**: After the gate is released, `rest()` collects pushes until `SILENCE` (500 ms) passes with nothing new. On a slow CI runner, the mover's `requestId` answer can arrive later than that, and the `anyMatch(requestId)` assertion then fails although the code is correct.
- **Fix**: Wait explicitly for the mover's `requestId` push with `RECEIVE_TIMEOUT`, then drain the rest with the silence window.
- **Decision**: FIXED. After the gate is released, the mover's pushes are read with `RECEIVE_TIMEOUT` until the `requestId` answer arrives; the rest is drained with the silence window. `PvpPublishOrderTests` passes.

### F3 — Deadline check in the agreement test uses a production timing helper

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java:563-582
- **Detail**: The plan's formula for the expected deadline was turn start + `TURN_LIMIT` + bonus. The test computes it as clock + `FxTimings.fragmentMs(...)` + `TURN_LIMIT` + `TURN_GRACE` + bonus, which is what the server actually stores, so the drift is justified. It does weaken the oracle a little: a bug in `FxTimings` would move the expected and the actual deadline together.
- **Fix**: Accept as is, and note the drift in the plan, or add one `FxTimings` unit test with literal values.
- **Decision**: FIXED. The new `src/test/java/com/example/itcardbrawl/game/FxTimingsTests.java` pins `fragmentMs` to literal milliseconds. Break-checked: with `PLAY_MS` changed, the test goes red.

### F4 — The version guard orders pushes only; small gaps around it

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/api/MatchUpdates.java:71-74; src/main/java/com/example/itcardbrawl/game/RematchService.java:22, :156
- **Detail**:
  - **Duplicate state for the mover:** `stored()` can return a version that is still waiting for its own publish. The mover then gets that state twice: first with the `requestId` and no animation fragment, then again with the fragment. Consistency is fine, but an animation may replay.
  - **Pushes only:** HTTP responses (`GET current`, the invite join response, the rematch offer response) are not recorded in the per-player version bookkeeping, so a delayed older push can still arrive after one of them.
  - **Rematch offers:** `Offer.original` keeps the version from when the offer was made. That is safe today, but if a later write that bumps the version on a finished match ever publishes, the old offer's re-publish would be dropped as outdated without any error.
- **Fix**: Leave as is. If F1 is fixed with Fix A, re-read the current entry version in `RematchService.change()`.
- **Decision**: SKIPPED. None of these gaps is reachable as a bug today.

### F5 — Pruning is a new public `@EventListener` on `RematchService.Started`

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: src/main/java/com/example/itcardbrawl/api/MatchUpdates.java:109-111
- **Detail**: The plan only said "prune when the match leaves the store". The implementation adds a public `started(...)` listener, which is correct because both `MatchStore.save` call sites publish `Started`. Computer matches also get bookkeeping entries, but the map stays bounded by the store's size.
- **Fix**: None needed.
- **Decision**: SKIPPED. Correct as is; no action needed.

### F6 — §6.6 is longer than planned, and test-plan §3/§4 are now stale

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/foundation/test-plan.md §3, §4, §6.6
- **Detail**: §6.6 is two long bullets, about 5 wrapped lines, against the planned 2–3 lines. §3 still lists Phase 1 as "change opened", and §4 still says "STOMP two-session integration: none yet". Both stayed as they were because of the rule that §1–§5 are frozen.
- **Fix**: Let `/10x-test-plan` refresh §3/§4 when it moves to its next phase.
- **Decision**: FIXED. §6.6 is trimmed to 2 bullets and now mentions the lock-order fix. §3/§4 are left for the next `/10x-test-plan` run.
