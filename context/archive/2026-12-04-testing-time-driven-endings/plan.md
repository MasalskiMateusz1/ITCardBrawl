# Time-driven match endings tests (test-plan Phase 3) Implementation Plan

## Overview

Prove risk #4 of `context/foundation/test-plan.md`: the turn deadline, abandonment after 3 consecutive timeouts and
resign end the match with the right winner and reason, and both players are told — without real time passing. Along
the way, make the Polish abandonment reason describe the actual rule and make the archived F6 "FIXED" claim true (the
sweep visits only matches with a running timed turn).

## Current State Analysis

From `research.md` (same folder):

- Game time is one replaceable `Clock` bean (`src/main/java/com/example/itcardbrawl/game/GameConfig.java:28-32`). Nine
  test classes swap it for `@Primary MutableClock`; the scheduler is off in tests
  (`src/test/resources/config/application.properties:9`) and tests call `TurnDeadlineSweeper.sweep()` by hand.
- Three paths end a turn by the deadline through one `timeOut(...)` (`MatchService.java:352-366`): the sweep
  (`expire`, `:272-293`, publishes to everyone), a lazy read (`current`, `:303-334`) and a late move (`move`,
  `:203-237`, stores the timeout, publishes to everyone but the mover, then throws STALE).
- Only `Move.EndTurn` resets the mover's count (`MatchService.java:220-222`); 3 timeouts → `engine.abandon`, winner
  `side.opponent()`, `ABANDONED` (`:356-364`).
- Abandonment is asserted only internally (`TurnDeadlineSweeperTests:108`) and in the formatter unit test. No test
  shows either player receiving `result.reason = ABANDONED` or its sentence; no test covers abandonment vs the
  computer, the lazy paths, or that plays/attacks do not reset.
- Resign on the *other* player's turn is covered for both players (`PvpMessagingTests:286`); on the resigner's own
  PvP turn it is pinned only in the engine; the winner's sentence is never asserted over the wire.
- The Polish reason says "3 tury z rzędu bez ruchu" (*without a move*) — `MatchLogFormatter.java:213-216` and
  `frontend/src/app/i18n/pl.ts:187-190` — while the rule counts turns *ended by the time limit*, moves or not. English
  ("turns in a row timed out") matches the rule.
- `TurnDeadlineSweeper.sweep()` iterates every stored match (`TurnDeadlineSweeper.java:41`, `MatchStore.java:235-238`),
  contrary to archived PvP review F6.

## Desired End State

- Backend tests, all on `MutableClock` with no sleep for game time, prove: the deadline boundary; the counter rules
  (EndTurn resets; play/attack and the opponent's actions do not); abandonment through each of the three paths and
  against the computer; and, over the two-player STOMP harness, that both players receive `ABANDONED`/`RESIGNED`, the
  mirrored winner and their own sentence in their own language.
- The Polish abandonment reason reads "… — czas tury minął 3 razy z rzędu" in the backend log and the SPA.
- The sweep visits only matches whose active side is a player with a deadline.
- Test-plan §6.4 explains how to add a time-driven ending test.

Verify: `./mvnw -B verify`, `cd frontend && npx ng test --watch=false`, `cd frontend && npm run build`.

### Key Discoveries:

- Two-player harness: `PvpMessagingTests` `table()` + `ChannelStompClient.payload/next` (`api/ChannelStompClient.java:107-213`);
  `PvpSyncContractTests` `pushPair` checks both pushes against the `MatchStore` (`api/PvpSyncContractTests.java:484-491`).
- Service-level helpers to reuse: `hostTimesOut/hostEndsTurn/guestEndsTurn` (`game/TurnDeadlineSweeperTests.java:182-197`),
  `playCard(match)` (`game/MatchServiceTests.java:189-195`).
- Rendered assertion style: `$.view.result.reason`, `$.view.result.winner` (relative to the viewer),
  `$.view.log[*].text` (`api/PvpMessagingTests.java:284-305`).
- Each client's language is set by the frame header on `send(..., lang)`; a client that never sends gets its last
  known language (`api/PvpMessagingTests.java:170-173`).
- The context's clock only advances: derive every time from `clock.instant()` or the stored `turnDeadline`
  (`api/PvpMessagingTests.java:83`).
- `MatchStore.update` keeps the version when the change returns the same entry (`MatchStore.java:264-265`), so today's
  sweep of a finished match is a no-op write — F6 is cost, not behaviour.

## What We're NOT Doing

- No change to the abandonment rule (only EndTurn resets; 3 timeouts; per side) — the tests pin it.
- No reason shown for a single timeout: a timed-out turn logs the same `TurnEnded` as a manual one
  (`MatchEngine.java:451`); "told why" applies to abandonment and resign.
- No fix for F4 / the SPA countdown drift (no remaining time in `TurnView`) — recorded in test-plan §6.4 as a known gap,
  belongs to its own change.
- No test of the real scheduler firing (registration is already pinned in `config/SchedulingConfigTests.java:21-35`).
- No REST resign (resign is STOMP only) and no lazy-read (GET) abandonment over the wire — service level only.
- No expected values computed with production `FxTimings` (archived sync-contract F3); deadlines come from the store.
- No e2e or visual-baseline changes (the overlay text change is not in a screenshot fixture).

## Implementation Approach

Cost × signal: counter and boundary rules at service level (fast, internal state is the contract there); "both players
are told why" at the STOMP two-session level, where a publication bug would actually show. Every assertion's oracle is
independent of the code under test: PRD FR-009, the archived PvP rule, the `MatchStore` entry, and literal PL/EN
sentences written in the test. Fix the Polish text first so the over-the-wire tests assert the final wording.

## Critical Implementation Details

- **Lazy move path ordering:** a move after the deadline stores the timeout, pushes it to the *other* player, then the
  mover gets a STALE error (no push). The mover sees `ABANDONED` only on its next read (`matchService.current` /
  REST current). Assert in that order; do not expect a push to the mover.
- **Shared clock per context:** STOMP test classes share one Spring context; always advance relative to the stored
  deadline (`deadline - now + 1 ms`, or a generous `TURN_CAP + playback` margin), never to a fixed instant.

## Phase 1: Polish abandonment reason

### Overview

Make the Polish reason say the turn time ran out, matching the rule and the English text.

### Changes Required:

#### 1. Backend log sentence

**File**: `src/main/java/com/example/itcardbrawl/api/MatchLogFormatter.java`

**Intent**: Replace "N tury z rzędu bez ruchu" with "czas tury minął N razy z rzędu"; update the comment above it.

**Contract**: `timeoutsPl()` returns `"czas tury minął %d %s z rzędu"` with `PolishNumberForms.form(count, "raz", "razy",
"razy")`; for 3 → "czas tury minął 3 razy z rzędu". Full sentences: "Wygrywasz: przeciwnik opuścił partię — czas tury
minął 3 razy z rzędu" / "Przegrywasz: opuszczasz partię — czas tury minął 3 razy z rzędu".

#### 2. SPA overlay text

**File**: `frontend/src/app/i18n/pl.ts`

**Intent**: Same wording in the result overlay's `abandoned(won, n)`; keep the existing helper style for the count
form ("raz"/"razy").

**Contract**: `abandoned` output equals the backend sentences above for `n = 3`.

#### 3. Specs

**Files**: `src/test/java/com/example/itcardbrawl/api/MatchLogFormatterTests.java:283-298`,
`frontend/src/app/match-table/match-table.spec.ts:4156-4157`

**Intent**: Update the expected Polish sentences to the new literal strings.

### Success Criteria:

#### Automated Verification:

- No "bez ruchu" left in `src/` or `frontend/src/`: `grep -rn "bez ruchu" src frontend/src` is empty
- Backend tests pass: `./mvnw -B verify`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`

---

## Phase 2: Counter and deadline rules at service level

### Overview

Pin the timing rules where they live, with `MutableClock` and direct service/sweeper calls.

### Changes Required:

#### 1. Counter and abandonment paths

**File**: `src/test/java/com/example/itcardbrawl/game/TurnDeadlineSweeperTests.java`

**Intent**: Add tests:
- *A play does not reset the count*: the host plays a card (and, if one is available, attacks) in each of 3 turns but
  never ends them → the 3rd timeout finishes the match `(OPPONENT, ABANDONED)`.
- *The opponent's actions do not touch the host's count*: two host timeouts with guest EndTurns between → host count
  2, guest count 0 (extend the existing reset test's assertions rather than duplicating it if it already covers this).
- *After a reset the count starts again*: timeout, timeout, EndTurn, timeout, timeout → still in progress (exists at
  `:132`); one more timeout → `ABANDONED`.
- *Lazy read notices the 3rd timeout*: two sweeps, then advance past the deadline and call `service.current(GUEST)` (the
  waiting player) → the answer is FINISHED `ABANDONED` with the host losing, and one `TurnTimedOut` with
  `causedBy = GUEST` is published.
- *Late move notices the 3rd timeout*: two sweeps, then the host moves after the deadline → `StaleMoveException`, the
  stored match is FINISHED `ABANDONED`, the event's `causedBy` is the host, and the host's next `current` returns the
  finished state.

**Contract**: Reuse `hostTimesOut/hostEndsTurn/guestEndsTurn`; add a "host plays a card" helper based on
`MatchServiceTests.playCard`. Assertions on `Match.status()`, `Match.result()`, `Entry.timeouts(side)`, and the
`TurnTimedOut` events list.

#### 2. Abandonment vs the computer and the deadline boundary

**File**: `src/test/java/com/example/itcardbrawl/game/MatchServiceTests.java`

**Intent**: Add tests:
- *A player abandons a computer match*: in a match vs the computer, the player times out 3 turns in a row (each
  timeout is followed by the computer turn) → FINISHED, `MatchResult(OPPONENT, ABANDONED)`, no further deadline, and
  the outcome carries no computer replay after the abandonment.
- *Boundary*: advance the clock to exactly the stored `turnDeadline` → `current` changes nothing (same turn, same
  version); advance 1 ms more → the turn is ended.

**Contract**: Deadline read from `store.find(id).turnDeadline()`, not from `FxTimings`.

### Success Criteria:

#### Automated Verification:

- New service tests pass: `./mvnw -B test -Dtest=TurnDeadlineSweeperTests,MatchServiceTests`
- Deliberate break caught: making a `PlayCard` reset the count (`withTimeouts(side, 0)` in the play branch) turns the
  play-does-not-reset test red; reverted
- Deliberate break caught: `now.isAfter` → `!now.isBefore` in `expired` turns the boundary test red; reverted
- Backend tests pass: `./mvnw -B verify`

---

## Phase 3: Endings reach both players over STOMP

### Overview

Prove "both players are told why" where publication can break: the two-session STOMP harness.

### Changes Required:

#### 1. Two-player ending tests

**File**: `src/test/java/com/example/itcardbrawl/api/PvpMessagingTests.java` (or `PvpSyncContractTests.java` where
`pushPair`'s store check is wanted — pick one file for all three tests)

**Intent**: Add tests:
- *Abandonment by the sweep reaches both*: one player has sent a frame in `pl`, the other in `en` (so each has a
  known language); the active player times out 3 turns in a row (sweep each time; the other ends its turns over STOMP).
  The final pushes: both `FINISHED`, `result.reason = ABANDONED`, winner `OPPONENT` for the abandoner and `PLAYER` for
  the other, and each log contains its own literal sentence ("Przegrywasz: opuszczasz partię — czas tury minął 3 razy
  z rzędu" / "You win: your opponent abandoned the match — 3 turns in a row timed out", or the reverse by language).
- *Abandonment noticed by a late move*: after two sweep timeouts, the abandoner sends an end-turn after the deadline →
  the abandoner gets a STALE error on `/user/queue/errors` and no match push; the other player gets a push with
  `ABANDONED` and its sentence; the abandoner's next read (`matchService.current` or REST current) shows FINISHED
  `ABANDONED` with winner `OPPONENT`.
- *Resign on the resigner's own turn*: the *active* player resigns → both pushes FINISHED `RESIGNED`, mirrored winners,
  the resigner's "You lose: you resigned"/"Przegrywasz: poddajesz partię" and the winner's "Wygrywasz: przeciwnik się
  poddał"/"You win: your opponent resigned" in their languages. Also assert the winner's sentence in the existing
  other-turn resign test (`PvpMessagingTests:286`).

**Contract**: Only rendered JSON (`$.view.status`, `$.view.result.*`, `$.view.log[*].text`, `$.requestId`, error
`code`). No `Thread.sleep`; time moves only by `clock.advance` derived from the stored deadline.

### Success Criteria:

#### Automated Verification:

- New STOMP tests pass: `./mvnw -B test -Dtest=PvpMessagingTests` (or the chosen class)
- Deliberate break caught: `MatchUpdates.timedOut` skipping non-`causedBy` recipients for a finished match (e.g.
  publishing only to `causedBy`) turns the abandonment tests red; reverted
- Deliberate break caught: swapping the winner in `MatchEngine.forfeit` (`side` instead of `side.opponent()`) turns the
  resign and abandonment tests red; reverted
- No `sleep` added for game time: `git diff` of the test files has no `Thread.sleep` / `TimeUnit...sleep`
- Backend tests pass: `./mvnw -B verify`

---

## Phase 4: F6 — sweep only matches with a running timed turn

### Overview

Make the sweep skip finished matches and matches without a player deadline, as archived review F6 claimed.

### Changes Required:

#### 1. Store query

**File**: `src/main/java/com/example/itcardbrawl/game/MatchStore.java`

**Intent**: Add a snapshot query of the ids of matches where a player is to move with a deadline; keep `matchIds()`
only if other callers use it.

**Contract**: `Set<UUID> timedMatchIds()` — ids whose entry has `isHumanTurn() && turnDeadline() != null`; a snapshot
like `matchIds()`.

#### 2. Sweeper

**File**: `src/main/java/com/example/itcardbrawl/game/TurnDeadlineSweeper.java`

**Intent**: Iterate `store.timedMatchIds()` instead of all matches; `expire` keeps its own atomic expiry check, so a
match that finishes between the snapshot and the update is still safe.

**Contract**: `sweep()` behaviour for timed matches unchanged; invites and rematches still expire every sweep.

#### 3. Tests

**Files**: `src/test/java/com/example/itcardbrawl/game/MatchStoreTests.java`, `TurnDeadlineSweeperTests.java`

**Intent**: Store test: a running PvP match is listed; a finished match and (if constructible) an entry with no deadline
are not. Sweeper test: after a match is finished by resign, advancing past any old deadline and sweeping leaves its
stored entry identical (same version) — kept as a regression guard for the filter.

### Success Criteria:

#### Automated Verification:

- Store and sweeper tests pass: `./mvnw -B test -Dtest=MatchStoreTests,TurnDeadlineSweeperTests`
- Deliberate break caught: `timedMatchIds()` returning all ids turns the store test red; reverted
- Backend tests pass: `./mvnw -B verify`

---

## Phase 5: Document the pattern

### Overview

Leave the recipe in the test plan so the next time-driven test follows it.

### Changes Required:

#### 1. Test plan

**File**: `context/foundation/test-plan.md`

**Intent**: Fill §6.4 "Adding a time-driven ending test" (MutableClock override, advance from the stored deadline,
`sweep()` by hand, which layer for counter rules vs "both told", the lazy-move STALE ordering, literal PL/EN oracles,
no sleeps); set the §4 "controllable clock (backend)" row to the existing `MutableClock` pattern; apply the research
backport to risk #4's guidance ("must challenge" → "a green service-level abandonment test means both players are told
why"); note F4 (no remaining time in `TurnView`, countdown drift) as a known gap.

**Contract**: §2/§4/§6 text only; no file:line anchors in §2 (test-plan principle #3).

### Success Criteria:

#### Automated Verification:

- §6.4 no longer reads "TBD": `grep -n "6.4" -A3 context/foundation/test-plan.md`

#### Manual Verification:

- A reader can add a new time-driven ending test by following §6.4 alone

---

## Testing Strategy

### Unit Tests:

- Formatter: new Polish sentences (Phase 1).
- Store: `timedMatchIds()` filter (Phase 4).

### Integration Tests:

- Service + sweeper with `MutableClock`: counter rules, three paths, vs computer, boundary (Phase 2).
- STOMP two-session: abandonment via sweep and late move, resign on own turn, sentences for both (Phase 3).

### Manual Testing Steps:

1. Read §6.4 cold and confirm it is enough to write a new time-driven test.

## Performance Considerations

The sweep now skips finished matches; the filter is a scan of the in-memory map every 500 ms, as before, without the
per-match `update` call.

## Migration Notes

None (in-memory store; text change only).

## References

- Research: `context/changes/testing-time-driven-endings/research.md`
- Test plan risk #4: `context/foundation/test-plan.md` §2, §3 Phase 3
- PRD FR-009: `context/foundation/prd.md:106`
- Archived PvP rule: `context/archive/2026-12-03-pvp/plan.md:557-565`; review F4/F6:
  `context/archive/2026-12-03-pvp/reviews/impl-review.md:78-114`
- Similar tests: `src/test/java/com/example/itcardbrawl/game/TurnDeadlineSweeperTests.java:108`,
  `src/test/java/com/example/itcardbrawl/api/PvpMessagingTests.java:177, 286`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Polish abandonment reason

#### Automated

- [x] 1.1 No "bez ruchu" left in `src/` or `frontend/src/` — 9b7878e
- [x] 1.2 Backend tests pass: `./mvnw -B verify` — 9b7878e
- [x] 1.3 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 9b7878e

### Phase 2: Counter and deadline rules at service level

#### Automated

- [x] 2.1 New service tests pass — 26d50fe
- [x] 2.2 Deliberate break caught: a play resetting the count — 26d50fe
- [x] 2.3 Deliberate break caught: boundary `isAfter` → `!isBefore` — 26d50fe
- [x] 2.4 Backend tests pass: `./mvnw -B verify` — 26d50fe

### Phase 3: Endings reach both players over STOMP

#### Automated

- [x] 3.1 New STOMP tests pass — d2786e0
- [x] 3.2 Deliberate break caught: timeout push not reaching the other player — d2786e0
- [x] 3.3 Deliberate break caught: swapped forfeit winner — d2786e0
- [x] 3.4 No sleep added for game time — d2786e0
- [x] 3.5 Backend tests pass: `./mvnw -B verify` — d2786e0

### Phase 4: F6 — sweep only matches with a running timed turn

#### Automated

- [x] 4.1 Store and sweeper tests pass — f578a7b
- [x] 4.2 Deliberate break caught: `timedMatchIds()` returning all ids — f578a7b
- [x] 4.3 Backend tests pass: `./mvnw -B verify` — f578a7b

### Phase 5: Document the pattern

#### Automated

- [x] 5.1 §6.4 no longer reads "TBD" — 802d4ca

#### Manual

- [x] 5.2 A reader can add a new time-driven ending test by following §6.4 alone — 802d4ca
