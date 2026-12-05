<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Time-driven match endings tests (test-plan Phase 3)

- **Plan**: context/changes/testing-time-driven-endings/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5
- **Date**: 2026-12-05
- **Verdict**: APPROVED
- **Findings**: 0 critical, 0 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | PASS |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Evidence: every planned item is in commits 9b7878e..34bb3e5 and matches its intent (no DRIFT, MISSING or EXTRA). The only production changes are MatchLogFormatter, pl.ts, MatchStore and TurnDeadlineSweeper. `timedMatchIds()` is lock-safe: immutable `Entry`, a compare-and-set `update`, and `expire` re-checks atomically. Its filter equals the first two conditions of `expired()`, so sweep behaviour is unchanged. Gates: no "bez ruchu", no sleeps, §6.4 filled, `./mvnw -B verify` 456/0. The frontend gate was verified on the committed state in a clean worktree in Phase 1; no later phase touched the frontend. Known and accepted by the plan: the Phase 4 sweeper regression test passes with or without the filter, and MatchStoreTests is the test that catches that break.

## Findings

### F1 — test-plan §6.6 calls timedMatchIds() an "index"

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: context/foundation/test-plan.md:230
- **Detail**: The §6.6 note says archived F6 ("sweep uses an index of timed turns") "is now real (`timedMatchIds()`)". `timedMatchIds()` is not an index. It is a filtered scan over every stored entry on each sweep, and what it saves is the per-match `update`. The cost is fine, since the store is bounded by the number of players; only the wording overstates.
- **Fix**: Reword to "the sweep now visits only matches with a running timed turn (`timedMatchIds()`, a filtered scan, not an index)".
- **Decision**: FIXED

### F2 — Timed-turn predicate duplicated in store and service

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/main/java/com/example/itcardbrawl/game/MatchStore.java:243 and MatchService.java:390
- **Detail**: `isHumanTurn() && turnDeadline() != null` is written in both `timedMatchIds()` and `MatchService.expired()`. If one changes without the other, the sweep could skip matches that `expired()` would end.
- **Fix**: Add `Entry#isTimedTurn()` and use it in both places.
- **Decision**: FIXED (verify 456/0)

### F3 — Language-setting frame has no comment in the sweep test

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/test/java/com/example/itcardbrawl/api/PvpMessagingTests.java:351
- **Detail**: In `abandonmentBySweepReachesBothPlayers`, the waiting player sends an off-turn end-turn that is expected to be rejected. Its only purpose is to set that player's language, and nothing in the test says so (the resign test at :324 at least has `.as("ruch poza swoja tura")`).
- **Fix**: Add a one-line English comment: "An off-turn frame, rejected; it only sets the waiting player's language (en)."
- **Decision**: FIXED (one comment covering both off-turn frames, :353 and :357)

### F4 — Stale test-plan lines outside Phase 5's scope

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: context/foundation/test-plan.md:85, :9, §8
- **Detail**: The §4 row "STOMP two-session integration | none yet" has been out of date since rollout Phase 1; "Last updated: 2026-12-04" and the §8 freshness dates were not updated. (The stale §3 Phase 3 status in HEAD is already changed in the user's uncommitted edit.) The user chose to leave these during Phase 5.
- **Fix**: Point the §4 row at `ChannelStompClient` / `PvpMessagingTests` (§6.1) and update the date when the §3 edit is committed.
- **Decision**: FIXED (§4 row names `ChannelStompClient`; Last updated set to 2026-12-05; §8 left alone)
