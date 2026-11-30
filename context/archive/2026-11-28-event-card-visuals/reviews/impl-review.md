<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Event-card visuals (plays you can see)

- **Plan**: context/changes/event-card-visuals/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6
- **Date**: 2026-11-30
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Success criteria: on HEAD e451910, `./mvnw -B verify`, `ng test` (247/247), `npm run build` and `npm run e2e:linux` (32/32) all pass. Every Manual row was confirmed by the user. Hidden information holds: the computer's draws send `instanceId` null, and the test covers `replay[*].actions`. The deadline equals the sum of step `fxMs` with no padding added by the SPA. The NOT-doing list is respected.

## Findings

### F1 — Budget float shows the wrong gain after a card that pays and gains in one move

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/fx/fx-player.ts:634-636; src/main/java/com/example/itcardbrawl/api/ActionView.java:154
- **Detail**: The SPA computes the gain as `action.current` minus the budget in the view before the move. The engine deducts the card's cost without logging an event (MatchEngine.java:311). The server already knows the real starting value (`BudgetChanged.previousCurrent`) but doesn't send it.
  - Example: "Vending machine coffee" (cost 1, +2) played with a budget of 3 shows "+1" instead of "+2".
  - At the cap: 10 → 9 → 10 shows no cue at all, but the server still allots 500 ms to the slot.
  - The spec at match-table.spec.ts:2776 sends a BUDGET action without a PLAY, so it doesn't catch this.
- **Fix**: Send `previous` (from `BudgetChanged.previousCurrent`) in `ActionView.Budget` and the TS `BudgetAction`. Float `current - previous`, and add a spec with PLAY + BUDGET in one move.
  - Strength: The server already has the value, so the client no longer has to reconstruct it.
  - Tradeoff: A small change to the API contract (one field), plus the e2e fixtures.
  - Confidence: HIGH. Confirmed in MatchEngine.java:311 and fx-player.ts:634.
  - Blind spot: Other places that derive a delta from the previous view weren't checked.
- **Decision**: FIXED (ActionView.Budget.previous; the float is current − previous; new spec PLAY+BUDGET)

### F2 — The last replay step plays only BUDGET; the computer's non-lethal overtime and trap expiry aren't animated

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality / Plan Adherence
- **Location**: frontend/src/app/match-table/match-table.ts:1444-1458 (`finishReplay`); src/main/java/com/example/itcardbrawl/game/FxTimings.java:103-109 (`replayMs`)
- **Detail**: The last step holds the computer's end of turn and the start of the player's turn. That covers the computer's OVERTIME abilities (MatchEngine.endTurn ~405) and the expiry of the player's events (startTurn ~438). When the match is still in progress, `finishReplay` plays only the BUDGET actions, so non-lethal overtime damage to the player jumps without a bolt. The plan asks for a bolt for OVERTIME (plan.md:410); p6 fixed only the lethal case. Also, `replayMs` leaves the last step out of the deadline, yet the SPA plays BUDGET there (500 ms with `busy()` blocking input). That goes against the rule that the allowance equals the SPA's wait. It costs about 0.5 s per turn.
- **Fix A ⭐ Recommended**: Play every action of the last step (or BUDGET, ABILITY and EXPIRED) before the countdown starts, and have `FxTimings.replayMs` include the last step's `fxMs`.
  - Strength: Restores the "allowance = wait" invariant and animates overtime on both sides, the same way the lethal case already works.
  - Tradeoff: The player's turn starts a little later (by that step's fxMs, at least 700 ms). Backend deadline tests and SPA replay specs need updating.
  - Confidence: MED. The SPA path already exists for the FINISHED branch, but the countdown timing needs care.
  - Blind spot: The last step's DRAW for the player is shown by the final view's fly-in, so it must be filtered out to avoid showing the draw twice.
- **Fix B**: Also play ABILITY and EXPIRED, overlapping the countdown as BUDGET does now, and leave the server unchanged.
  - Strength: Minimal change in the SPA only.
  - Tradeoff: It deepens the gap between the deadline and the SPA's wait. The player loses about 0.75–1.5 s while `busy()` blocks input.
  - Confidence: HIGH that it works, LOW that it's the right model.
  - Blind spot: How this interacts with `endTurnIfTimeUp` near the end of the turn.
- **Decision**: FIXED via Fix A (the last step plays before the countdown; replayMs counts every step)

### F3 — The plan doesn't record the deviations and user-directed additions

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence / Scope Discipline
- **Location**: context/changes/event-card-visuals/plan.md
- **Detail**: These appear only in commit messages:
  - `BudgetChanged` has an extra `previousCurrent` field.
  - The reveal holds at the centre instead of flying into the board slot or the events pile.
  - The new `opponent-hand/` component and the `--color-budget` token.
  - `CardFaceView.ability`.
  - The user-directed gesture change: a dragged targeted event parks at the centre with an arrow, against "Gestures stay".
  - The returned fragment of an end of turn that ends the match. `GET /current` can now carry `actions`, against the P1.4 contract "empty for current".
  - The timing tune left every value at its default.
- **Fix**: Add a short "## Deviations from plan" section to plan.md, outside the phase blocks, listing these points.
- **Decision**: FIXED (added "## Deviations from plan" to plan.md)

### F4 — The finishing overtime on the timed-out move path is lost

- **Severity**: 💬 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/game/MatchService.java:100-104
- **Detail**: A move sent after the deadline ends the turn automatically, and the response is a 409. If the player's OVERTIME ends the match there, `moveBase` is discarded. The Entry stores nothing, so the next `GET /current` shows game over without the bolt. This is rare.
- **Fix**: Store the base of the finishing fragment in the Entry (like `pendingReplayBaseLogSize`) and return it once on the next read.
  - Strength: Covers the last path, the same way the computer's replay after a timeout already works.
  - Tradeoff: One more field in Entry and one more test, for a rare case.
  - Confidence: HIGH. The pattern already exists for `pendingReplay`.
  - Blind spot: None significant.
- **Decision**: FIXED (Entry.pendingMoveBaseLogSize returned once by current())

### F5 — Durations and log owners are recomputed over the whole log

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/api/ActionView.java:113, 192-208; src/main/java/com/example/itcardbrawl/game/FxTimings.java:91-99
- **Detail**: Each `fromLog` and `stepMs` call recomputes `FxTimings.durations` over the whole domain log. `owner()` and `eventTarget()` scan the log for every event. That is O(steps × log) per response, up to O(n²). The log is bounded by the length of a match, so the cost is small today.
- **Fix**: Compute durations once per response, and build the CardPlayed-side and target maps in a single pass.
- **Decision**: FIXED (durationMs per event; fromLog maps built in one pass)

### F6 — `isTrap` is duplicated, and the formatter throws on FX-only events

- **Severity**: 💬 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/main/java/com/example/itcardbrawl/game/FxTimings.java:122; src/main/java/com/example/itcardbrawl/api/ActionView.java:210; src/main/java/com/example/itcardbrawl/api/MatchLogFormatter.java:77-78
- **Detail**: `isTrap(CardInstance)` appears word for word in two places. `format()` throws for `CharacterHealthChanged` and `BudgetChanged`, so any future caller that forgets `MatchEvent.visibleInLog` will return a 500.
- **Fix**: Move `isTrap` to a single place (e.g. `Card.hasEffect(EffectKind.TRAP)`), and add a test that the formatter handles every `visibleInLog` type.
- **Decision**: FIXED (Card.hasEffect; MatchLogFormatterTests covers visibleInLog)
