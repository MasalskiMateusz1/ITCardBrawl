---
date: 2026-12-04T23:44:16+01:00
researcher: Claude (Opus 5.5) for Mateusz Masalski
git_commit: 7ac70b6
branch: ui-remaining-screens
repository: a-cards (ItCardBrawl)
topic: "Ground test-plan Phase 3 (Time-driven endings, risk #4): deadline, abandonment, resign for both players without real time"
tags: [research, testing, match-service, turn-deadline-sweeper, match-updates, stomp, mutable-clock]
status: complete
last_updated: 2026-12-04
last_updated_by: Claude (Opus 5.5)
---

# Research: Time-driven match endings (test-plan Phase 3, risk #4)

**Date**: 2026-12-04T23:44:16+01:00
**Researcher**: Claude (Opus 5.5) for Mateusz Masalski
**Git Commit**: 7ac70b6 (working tree has uncommitted Phase 2 review fixes in SPA files; none in the paths cited here)
**Branch**: ui-remaining-screens
**Repository**: a-cards (ItCardBrawl)

## Research Question

From `change.md` (rollout Phase 3 of `context/foundation/test-plan.md`): prove that at the deadline the turn ends for both
players, that on the 3rd consecutive timeout the right side loses and both are told why, and that resign works on
either turn and ends the match for both — without real time passing. Ground the time source and deadline sweep, the
timeout counter and its reset, and how endings are pushed to both members; locate existing tests; challenge "real time
has to pass"; avoid sleeps and one-sided assertions.

## Summary

- **"Real time has to pass" is already refuted in this codebase.** Game time comes from one `Clock` bean
  (`GameConfig.java:28-32`); every timed backend test in the 9 classes listed below swaps it for a `@Primary MutableClock`
  and calls `TurnDeadlineSweeper.sweep()` by hand, with the scheduler off (`src/test/resources/config/application.properties:9`).
  The test plan's §4 row "controllable clock (backend): none yet" is stale.
- **Deadline expiry is well covered**, including over STOMP to both PvP players (`PvpMessagingTests:177`,
  `PvpSyncContractTests:209`), but those push assertions check turn number/agreement, not any ending reason.
- **Abandonment is covered only below the transport**: `TurnDeadlineSweeperTests:108` (sweep path, PvP, internal
  `MatchResult(OPPONENT, ABANDONED)`) and the formatter unit test. No test shows either player receiving a push with
  `result.reason = ABANDONED` or the abandonment text. Not tested: abandonment vs the computer, abandonment through the
  lazy `current`/`move` paths, and which actions reset the counter beyond EndTurn.
- **Resign** is covered over STOMP for both players on the *other* player's turn (`PvpMessagingTests:286`); resign on
  the resigner's *own* PvP turn is only pinned in the engine (`MatchEngineTests:691`); the winner's rendered text is
  not asserted at the transport level.
- **One product ambiguity the plan must settle**: the counter resets only on a manual EndTurn
  (`MatchService.java:220-222`), so a player who plays cards every turn but lets the clock run out abandons after 3
  such turns — while the Polish reason text says "3 tury z rzędu bez ruchu" ("3 turns in a row *without a move*",
  `MatchLogFormatter.java:213-216`). The English text ("timed out") matches the code; the Polish text does not.

## Detailed Findings

### Time source and the sweep

- `Clock` is a plain bean, `Clock.systemUTC()` (`src/main/java/com/example/itcardbrawl/game/GameConfig.java:28-32`),
  injected into `MatchService` (`MatchService.java:53, 66-71`), `InviteService` and `RematchService`.
- `TurnDeadlineSweeper.sweep()` (`game/TurnDeadlineSweeper.java:39-52`) runs `@Scheduled(fixedDelay = 500)`, calls
  `matchService.expire(id)` for every id in `store.matchIds()` (catching per-match `RuntimeException`), then expires
  invites and rematch offers.
- `store.matchIds()` returns all stored matches (`MatchStore.java:235-238`), not only timed ones (see Historical, F6).
- Scheduling is on unless `itcardbrawl.deadline-sweep.enabled=false` (`config/SchedulingConfig.java:84-87`); the test
  properties set it to false (`src/test/resources/config/application.properties:9`).
- Deadline formula (`MatchService.java:393-405`): `now + playback(replay or PvP end-of-turn fragment) + TURN_LIMIT 45 s
  + TURN_GRACE 3 s` (`MatchRules.java:40-43`); card plays add `CARD_PLAY_BONUS` 7 s up to `TURN_CAP` 90 s
  (`MatchRules.java:52-55`, `MatchService.java:408-411`).
- Expiry condition: `isHumanTurn && turnDeadline != null && now.isAfter(turnDeadline)` (`MatchService.java:389-391`)
  — strictly after, so a test advancing exactly to the deadline must see no change.

### Three paths that can end a turn by the deadline

All three call the same `timeOut(...)` (`MatchService.java:352-366`), inside an atomic `store.update*`:

1. `expire(matchId)` — the sweep (`MatchService.java:272-293`). Publishes `TurnTimedOut(outcome, causedBy = null)`.
2. `current(playerKey)` — lazy GET (`MatchService.java:303-334`). Caller gets the new state as the answer;
   `TurnTimedOut(outcome, playerKey)` tells the others (`:329-332`).
3. `move(...)` — lazy on a move (`MatchService.java:203-212, 232-237`). Stores the timeout and a pending replay for
   the caller, publishes `TurnTimedOut(..., playerKey)`, then throws `StaleMoveException`. So a move past the deadline
   is *not* "rejected with state unchanged" — it mutates.

### Timeout counter and abandonment

- Per side `consecutiveTimeouts` in `MatchStore.Entry` (`MatchStore.java:40-65`), all zero at match start; carried
  through `nextTurn` (`:136-137`).
- `timeOut` increments the active side's count; at `>= ABANDON_AFTER_TIMEOUTS` (3, `MatchRules.java:58`) it finishes
  the match with `engine.abandon(match, side)` → winner `side.opponent()`, reason `ABANDONED`
  (`MatchService.java:356-364`, `MatchEngine.java:58-72`). Otherwise the turn ends as a normal EndTurn (computer turn
  follows vs computer; PvP fragment otherwise).
- Reset: only `Move.EndTurn` resets the mover's count to 0 (`MatchService.java:220-222`). Play/attack do not reset;
  resign finishes the match. The opponent's counter is independent.
- Applies to any human side in both modes (the logic is side-generic; `humanSides` decides who has a deadline).

### Resign

- STOMP only: `/app/match.resign` (`api/MatchMessageController.java:94-99`) → `MatchService.resign`
  (`MatchService.java:249-262`), which works on either side's turn, rejects a wrong `matchId` as stale and a finished
  match as illegal (`MatchEngine.java:62-65`). No REST endpoint (`MatchController.java` has none).
- Resign publishes no event; both players learn through `MatchUpdates.moved` (`api/MatchUpdates.java:65-86`): the mover
  gets a push with their `requestId`, the other member a push with no `requestId`, each rendered `seenBy(side)` in that
  player's language.

### How endings reach both players

- `TurnTimedOut` → `MatchUpdates.timedOut` → `changed(outcome, causedBy)` (`MatchUpdates.java:88-118`): pushes to every
  player except `causedBy` (who got it as the HTTP answer or will resync after STALE). Each push is version-checked
  under a per-match lock (`:146-156`), so an ending push older than what a side already saw is dropped.
- Reason and per-viewer text: `MatchLogFormatter.matchEnded` (`api/MatchLogFormatter.java:192-210`), PL/EN, mirrored
  win/lose sentences for `RESIGNED` and `ABANDONED`. The view exposes `result` (winner relative to viewer, reason).
- `TurnView(number, active, timeLimitSeconds, bonusSeconds)` (`api/MatchView.java:149-157`) carries no absolute
  deadline or remaining time; the SPA counts down from `timeLimitSeconds + bonusSeconds`.

### Existing tests (all use MutableClock; none sleep for game time)

| Scenario | Mode / path | Test | Asserts |
|---|---|---|---|
| Deadline ends turn | vs computer, lazy read / move / sweep | `MatchServiceTests:348, 361, 383, 398`; `TurnDeadlineSweeperTests:151`; `MatchControllerTests:629, 642`; `MatchMessagingTests:873` | internal state; REST and STOMP render (self only) |
| Deadline ends turn | PvP, sweep, both players | `TurnDeadlineSweeperTests:81` (event, internal); `PvpMessagingTests:177, 271`; `PvpSyncContractTests:209` | both pushes: turn+1, actions, agreement with store; no reason text |
| Deadline ends turn | PvP, lazy paths | `MatchServiceTests:591, 602, 614` | internal |
| Abandon after 3 | PvP, sweep | `TurnDeadlineSweeperTests:108` | internal `MatchResult(OPPONENT, ABANDONED)`, event reason |
| Counter reset | PvP, EndTurn | `TurnDeadlineSweeperTests:132` | internal counts 2 / 0 |
| Abandon / resign texts | formatter unit | `MatchLogFormatterTests:283-290` | PL/EN both perspectives |
| Resign, other's turn | PvP STOMP, both | `PvpMessagingTests:286` | reason, mirrored winners, resigner's log text |
| Resign, turn not pinned | PvP STOMP, both | `PvpSyncContractTests:150` (resign at `:176`) | agreement; whose turn depends on seed |
| Resign, own turn | vs computer service / STOMP | `MatchServiceTests:687`; `PvpMessagingTests:307` | internal; rendered self |
| Resign, both turns | engine | `MatchEngineTests:676, 691` | result |

Clock override sites: `PvpMessagingTests:80-90`, `PvpSyncContractTests:125-133`, `MatchMessagingTests:333-341`,
`MatchControllerTests:79-87`, `InviteControllerTests:68-72`, `PvpPublishOrderTests:104-108`,
`PvpRematchLockOrderTests:86-90`, plus `MatchServiceTests` and `TurnDeadlineSweeperTests` (direct construction). The
context's clock only advances, so new tests must derive times from `clock.instant()` (comment at `PvpMessagingTests:83`).
Wall-clock waits that do exist are for message delivery, not game time: `ChannelStompClient.next()` polls ≤20 ms up to
5 s (`api/ChannelStompClient.java:48, 200-213`); silence windows 500 ms / 300 ms (`:50, :188`; `PvpMessagingTests:191`).

### Gaps that map to risk #4

1. Abandonment rendered to **both** players (reason `ABANDONED`, mirrored winner, each side's text) — untested.
2. Abandonment through the lazy `current` and `move` paths (the `causedBy` player gets an answer/STALE, the other a
   push) — untested; same `timeOut` code, different publication path.
3. Abandonment vs the computer (the human abandons; no computer turn after the 3rd timeout) — untested.
4. Counter semantics: card play/attack does not reset; the opponent's actions do not reset the timer side's count;
   a timeout after a reset starts from 1 — only the EndTurn reset is pinned.
5. Resign on the resigner's own PvP turn, rendered to both, with the winner's text — not pinned.
6. Deadline boundary: exactly at the deadline nothing happens, 1 ms after it ends (`isAfter`) — only "before" and
   "well after" are tested.
7. The real scheduler firing `sweep()` — only registration is tested (`config/SchedulingConfigTests.java:21-35`);
   low value given the sweep is a thin loop.

## Code References

- `src/main/java/com/example/itcardbrawl/game/GameConfig.java:28-32` — the replaceable game `Clock` bean
- `src/main/java/com/example/itcardbrawl/game/TurnDeadlineSweeper.java:39-52` — the sweep
- `src/main/java/com/example/itcardbrawl/config/SchedulingConfig.java:84-98` — scheduler toggle
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:203-237` — move: lazy timeout, stale after mutation
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:220-222` — the only counter reset
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:249-262` — resign
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:272-334` — expire (sweep) and current (lazy)
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:352-366` — timeOut / abandonment
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:389-405` — expiry predicate and deadline formula
- `src/main/java/com/example/itcardbrawl/game/MatchRules.java:40-58` — limits and `ABANDON_AFTER_TIMEOUTS`
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:48-72` — resign/abandon → forfeit
- `src/main/java/com/example/itcardbrawl/game/MatchStore.java:40-65, 136-168, 235-238` — per-side counts, matchIds
- `src/main/java/com/example/itcardbrawl/api/MatchUpdates.java:65-156` — pushes to both, version guard
- `src/main/java/com/example/itcardbrawl/api/MatchMessageController.java:94-99` — `/app/match.resign`
- `src/main/java/com/example/itcardbrawl/api/MatchLogFormatter.java:192-221` — ending texts, PL "bez ruchu"
- `src/main/java/com/example/itcardbrawl/api/MatchView.java:149-157` — `TurnView` (no remaining time)
- `src/test/java/com/example/itcardbrawl/game/MutableClock.java` — the test clock
- `src/test/java/com/example/itcardbrawl/game/TurnDeadlineSweeperTests.java:108, 132, 182-197` — abandonment/reset and helpers
- `src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java:125-133, 322-348, 380-397, 484-491` — duel harness, `pushPair`
- `src/test/java/com/example/itcardbrawl/api/ChannelStompClient.java:107-213` — two-session STOMP client

## Architecture Insights

- Time-driven behaviour is deterministic by construction: one injected `Clock`, a sweep that is a plain method, and
  a scheduler that tests switch off. The cheapest high-signal layer for risk #4 is the existing STOMP two-session
  harness (`PvpSyncContractTests`/`PvpMessagingTests`) with `clock.advance` + `sweeper.sweep()`; service-level tests
  (`TurnDeadlineSweeperTests`, `MatchServiceTests`) are the cheaper layer for counter semantics.
- Independent oracle sources for assertions: PRD FR-009 (`context/foundation/prd.md:106`: abandonment = "3 kolejne
  własne tury zakończone upływem limitu czasu"), the PvP plan rule (`context/archive/2026-12-03-pvp/plan.md:557-565`),
  and the `MatchStore` entry (used as oracle by `pushPair`). Avoid computing expected deadlines with production
  `FxTimings` (archived sync-contract F3 accepted this but noted it weakens the oracle); for endings, advancing well past
  `TURN_CAP + playback` is enough, and the boundary test can read the stored `turnDeadline`.
- Publication differs by path: sweep → everyone; lazy → everyone except the caller. A two-sided test of the lazy path
  must read the caller's answer (REST `current` or STALE then `current`) and the other player's push.

## Historical Context (from prior changes)

- `context/archive/2026-12-03-pvp/plan-brief.md:43-44`, `plan.md:96` — decided: same 45 s + bonus for both humans,
  500 ms sweep, "resign + 3 consecutive own-turn timeouts = abandonment", disconnects do not forfeit. **Supported** by code.
- `context/archive/2026-12-03-pvp/plan.md:557-565` — counter increments on a deadline end, resets when the side ends its
  turn itself, 3 → `ABANDONED`. **Supported** (`MatchService.java:220-222, 356-364`).
- `context/archive/2026-12-03-pvp/plan.md:613-617` — planned tests (PvP timeout to both, 3 timeouts → ABANDONED, reset,
  resign on opponent's turn in both modes). **Partial**: present at service level; "to both" for abandonment is not
  asserted on pushes.
- `context/archive/2026-12-03-pvp/reviews/impl-review.md:78-90` (F4, "FIXED locally: both seats receive remaining
  playable milliseconds") — **contradicted**: `TurnView` has no remaining-time field (`MatchView.java:149-157`).
- `context/archive/2026-12-03-pvp/reviews/impl-review.md:106-114` (F6, sweeper "now uses an index of timed human
  turns") — **contradicted**: `sweep()` iterates `store.matchIds()`, all stored matches (`TurnDeadlineSweeper.java:41`,
  `MatchStore.java:235-238`). Functionally harmless (`expired` is false for finished matches and the update returns the
  same entry), but the claimed fix is not in the code.
- `context/archive/2026-12-04-testing-pvp-sync-contract/research.md:119`, `plan.md:43` — a move into an expired turn
  mutates then answers STALE. **Supported** (`MatchService.java:203-212, 232-237`).
- `context/archive/2026-12-04-testing-pvp-sync-contract/plan.md:53` — time-driven endings left to Phase 3. **Supported**.
- Background-tab countdown drift (`context/archive/2026-12-04-testing-pvp-sync-contract/change.md:14`) — display-only,
  server deadline unaffected; out of scope for this backend phase.

## Related Research

- `context/archive/2026-12-03-pvp/research.md` — deadline for both sides, sweeper design
- `context/archive/2026-12-04-testing-pvp-sync-contract/research.md` — two-session harness, sweep/move publish race
- `context/changes/testing-table-playback-queueing/research.md` — SPA version rule that ending pushes must satisfy
- `context/changes/pvp-stats/research.md:84-95` — the four store-writing paths that can end a match

## Test-plan corrections to backport (§2/§4)

- §4 row "controllable clock (backend): none yet" → exists: `MutableClock` + `@Primary` override in 9 test classes.
- Risk #4 guidance "must challenge: real time has to pass" is already answered by the codebase; the live challenge is
  "a green service-level abandonment test means both players are told why" (they are not asserted to be).
- Cheapest layer stays "backend with a controllable clock", split: counter semantics at service level, "both told why"
  at the STOMP two-session level.

## Open Questions

1. **Counter reset semantics (product decision).** Code: only a manual EndTurn resets; plays do not. Polish text says
   "bez ruchu" (without a move), English says "timed out". Either the PL text is wrong or the rule is. The plan must
   pick one and test the chosen rule; this research does not decide it.
2. Should the PvP timeout push expose a reason (e.g. a "turn timed out" log line) to the waiting player? Not checked
   whether the end-of-turn fragment already carries a distinguishable event; the plan should check the log of a swept
   turn before asserting text.
3. F4/F6 "FIXED" claims without code: record for the plan (out of scope to fix here unless the plan decides otherwise).
