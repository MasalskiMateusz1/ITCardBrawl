<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Rules invariants across the catalog

- **Plan**: context/changes/testing-rules-invariants-across-the-catalog/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6
- **Date**: 2026-12-05
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Success criteria: `./mvnw -B verify` re-run at review time: 636 tests, 0 failures, 1 skipped (the intended generated killing-hit skip). All deliberate breaks were applied and seen red during implementation. Manual 6.2 confirmed by the user. Scope: the extra `.agents/.10x-cli-manifest.json` and the test-plan §3 status edit were added at the user's explicit request; no production code changed.

## Findings

### F1 — BUDGET_GAIN limit case starts from an illegal budget for cost ≥ 2

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/test/java/com/example/itcardbrawl/game/CardLimitsTests.java:384
- **Detail**: `budgetPosition(card, 9 + card.cost(), BUDGET_CAP)` gives current > max (and > 10) for any BUDGET_GAIN card costing more than 1. It is correct today only because `neu-coffee` costs 1; a future card would start from e.g. 11/10, a state the engine can never produce, and the "from current 9" intent can't be met.
- **Fix**: Start at `min(9 + cost, 10)` current with max 10, and expect `min(start − cost + n, 10)` from the card data (still 10 for `neu-coffee`).
- **Decision**: FIXED

### F2 — "Rejected play changes nothing" assertions can never fail

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/test/java/com/example/itcardbrawl/game/CardRulesTests.java:127-133; CardLimitsTests.java:432,437
- **Detail**: `untouched` is rebuilt from the same `player()`/`opponent()`/`log()` references of an immutable record (`Match`, `MatchSide` copy their lists), and a rejected `apply` throws without returning a state, so `isEqualTo` compares a value with itself. The plan asked for this check (a plan flaw); the rule is actually guarded by the `assertThatThrownBy` and `legalMoves` assertions next to it.
- **Fix**: Remove the three `isEqualTo(untouched)` assertions and their copies; keep the rejection and `legalMoves` checks.
- **Decision**: FIXED (two sites in code: CardRulesTests unaffordable, CardLimitsTests full board)

### F3 — Two expected values read from engine output

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/test/java/com/example/itcardbrawl/game/CardRulesTests.java:209,219,253,262 (HEALTH thresholds use `boardCharacter(...).damage()`); :362 (OVERTIME baseline `afterPlay.opponent().hp()`)
- **Detail**: The oracle rule forbids engine output as the expected value. Both values are always literals here (damage `WOUND` = 1; opponent HP `START_HP`), and the `.as(...)` texts already state the literal numbers, but a turn-start damage bug would shift the expectation with it.
- **Fix**: Use `WOUND` and `START_HP` literals in place of the engine reads.
- **Decision**: FIXED (the wound is `WOUND` only while no turn has ended, since the end of a turn clears damage on both boards: `woundOnTurnOf(side)`; 0 after expiry; OVERTIME expects `START_HP - 1`)

### F4 — Cookbook says "no private builders" but three helpers rebuild Match by hand

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Pattern Consistency
- **Location**: src/test/java/com/example/itcardbrawl/game/CardLimitsTests.java:504-514,549-552; CardRulesTests.java:600-613; context/foundation/test-plan.md §6.5 step 1
- **Detail**: `opponentTurn` (turn 2, OPPONENT to move), `copyOf`, `withCharacter`/`withBoard` build `Match`/`MatchSide` directly, because `MatchStates.match(...)` is fixed to turn 1 / PLAYER and can't replace one side. The cookbook and the code disagree.
- **Fix A ⭐ Recommended**: Add `MatchStates.match(turn, activeSide, player, opponent)` and `MatchStates.withBoard(match, side, board)`; drop the private copies.
  - Strength: Makes §6.5 true and gives the next rule test the turn-2 and board-swap tools it will need.
  - Tradeoff: A small refactor across two test classes; counts must stay 45/95.
  - Confidence: HIGH — the helpers are a few lines each and already exist privately.
  - Blind spot: None significant.
- **Fix B**: Soften §6.5 step 1 to "start from `MatchStates`; rebuild a side only for positions it can't express".
  - Strength: Docs-only, no code churn.
  - Tradeoff: Leaves duplicated rebuild logic that the next test will copy again.
  - Confidence: MED — depends on how often non-turn-1 positions are needed.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A (`MatchStates.match(turn, activeSide, …)`, `withBoard`, `withCharacter`, `finished`; private `copyOf` / `withBoard` / `withCharacter` removed; §6.5 step 1 lists the new helpers)

### F5 — Latent silent drop from the killing-hit and heal sources

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/test/java/com/example/itcardbrawl/game/CardLimitsTests.java:158
- **Detail**: `playerTargets` returns no targets for a card whose TARGET effects are not all DAMAGE/HEAL, so a future card with e.g. TARGET ATTACK plus PLAYER_DAMAGE would silently leave the killing-hit source. No catalog card does this today; the source-level `nonEmpty` guard would not notice one card missing.
- **Fix**: Derive player hits per effect (a PLAYER_DAMAGE or ON_PLAY_DAMAGE hit needs no target choice) instead of skipping the whole card.
- **Decision**: FIXED differently: `hitsOf` now throws (naming the card) when a card must be aimed at a character yet changes a player's HP, instead of silently dropping it; the per-effect version would need a character in the killing-hit position for a card that doesn't exist yet

### F6 — English exception messages in test helpers

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/test/java/com/example/itcardbrawl/game/ExpectedOutcome.java:123,140; CardRulesTests.java:526
- **Detail**: AGENTS.md keeps exception messages Polish; neighbouring helpers (`CatalogCards.java:66`, `CardLimitsTests.java:113`) already do.
- **Fix**: Translate the three messages to Polish.
- **Decision**: FIXED

### F7 — Small test-hygiene leftovers

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/test/java/com/example/itcardbrawl/game/CatalogGamesTests.java:94; CardLimitsTests.java:262,324
- **Detail**: `assertThat(games).isEqualTo(200)` only restates the loop constants; `CardLimitsTests:262` rebuilds the `nameOf(hit)` string inline; the full-hand DRAW case starts from an 11-card hand (accepted) without saying so, so a future engine hand-size check would look like a test bug.
- **Fix**: Drop the game-count assertion, use `nameOf(hit)`, and note "start hand 11" in the DRAW case comment.
- **Decision**: FIXED
