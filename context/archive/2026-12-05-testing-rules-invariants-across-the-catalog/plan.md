# Rules invariants across the catalog Implementation Plan

## Overview

Test plan §3 Phase 4 (risk #6): prove the PRD rules hold for **every card in the catalog**, not only the invented example cards. The change adds:

- parametrized backend tests that play each real card from a known position and check its exact outcome, with the expected value taken from the card's own data and the PRD numbers;
- the same check for generated cards covering every effect combination the catalog allows but no card uses yet;
- seeded whole games with the real decks that check the universal rules after every move.

A case that turns out red stays as a test, and `MatchEngine` is fixed in the same phase.

## Current State Analysis

From `research.md` (same folder):

- **Today's rule tests use no real cards.** Every rule has an example test in `MatchEngineTests`, all with invented cards built by private helpers (`MatchEngineTests.java:879-985`). Near-copies of those builders live in `ComputerOpponentTests:481-526` and `PositionEvaluatorTests:160-180`.
- **Whole-catalog tests check other things.** They cover data validity (`CardCatalogTests`), pricing (`CardPricingTests:58,72`) and balance outcomes (`BalanceSimulationTests:104`, `ComputerOpponentTests:56`). None checks rule behaviour per card.
- **`everyEventHasEffects` uses a fixed list.** It checks a hard-coded list of 16 ids (`CardCatalogTests.java:112-125`), so a new event card is never checked.
- **Some existing tests follow the constants they should guard.** `MatchEngineTests` asserts against `MatchRules` constants (`:165,:191,:389,:483,:641,:818`), so changing a constant changes the expectation with it.
- **Rules are mostly central, with per-kind branches.**
  - Central: `changeHp` (`MatchEngine.java:574-585`), `drawOne` (`:493-508`), cost and board checks in `playCard` (`:326-334`), and turn budget in `startTurn` (`:486-488`).
  - Per kind: the effect switch (`:162-185`, with the budget effects capped inline at `:171-181`) and the ability switch in `playCard` (`:372-381`). Modifiers act as auras through `CharacterStats.of`.
- **The catalog.** 31 card ids. Two playable decks of 30 cards: 10 faction cards ×2 plus 10 neutral cards ×1. `neu-daily-standup` is in no deck (pinned at `CardCatalogTests.java:106-108`).
  - All 11 `EffectKind` and all 5 `AbilityKeyword` values are used by at least one card.
  - Unused but allowed: scope `OWN_ALL`, HEAL on boards, modifiers on `TARGET`/`ALL_BOARDS`, and a negative `HEALTH`.
- **Cards are conserved.** Each side's cards are always in exactly one zone: deck, hand, board, graveyard or active events. Defeated characters go to the graveyard (`:288-289`), instant events to the graveyard (`:360`), events with a duration to active events (`:364`) and then the graveyard on expiry (`:469`), and burned cards to the graveyard (`:501`).
- **Tooling.** `@ParameterizedTest` is already in use (`api/PvpSyncContractTests.java:191`). Seeded play exists in test sources: `SeededRandom`, and `RandomPlayer`, which is hard-wired to `Side.PLAYER` (`RandomPlayer.java:16`). `BalanceSimulationTests` measures about 1.3 s per 1000 matches (`:55-58`).

## Desired End State

`./mvnw -B verify` runs, for every catalog card (the parameter source reads the catalog, 31 cards today):

- the card costs exactly its cost, and is rejected with the state unchanged when the budget is one short;
- each effect or ability changes HP, budget, hand, deck and characters by exactly what its data says, from a known position;
- every limit holds wherever it applies:
  - a killing hit ends the match for the right side and stops later effects;
  - healing is capped at 30;
  - DRAW burns on a full hand and loses on an empty deck;
  - budget effects stop at 10;
  - a full board rejects a character;
  - a finished match rejects every move.

Generated cards cover every allowed effect combination that no real card uses yet. Seeded whole games with the real decks check the universal rules after every move, and every deck card is played at least once across the run. The `MatchRules` values are pinned to the PRD numbers. Test plan §6.5 holds a recipe, and §6.6 has the Phase 4 notes.

Verify: `./mvnw -B verify` is green. Each phase's deliberate breaks turn its tests red.

### Key Discoveries:

- `changeHp` is the only HP writer (`MatchEngine.java:572-585`). A per-card test therefore mainly guards the per-kind branches, and any future path that skips that helper.
- `BUDGET_GAIN` caps *current* at 10, not at max: 3/3 + 2 → 5/3 (`MatchEngine.java:171-176`). This is intended ("this turn", resource-to-budget review F1). `BUDGET_MAX` raises max (cap 10) and leaves current unchanged (`:177-181`).
- A TARGET effect may hit either player (`EffectKind.java:98`, `MatchEngine.java:138-141`). The legal targets of an event come from `legalMoves`. Use them to *choose* moves, never as the expected value.
- Modifiers do nothing at the moment of play (`:182-184`). Their effect is seen in the next moves: attack damage dealt, survival, whether an attack is allowed. `defeatCharacters` runs after an event is registered (`:365`), so a negative `HEALTH` kills a character at once.
- `EffectKind.acceptsScope` and `acceptsAmount` (`EffectKind.java:58-65`) are the catalog's own contract for allowed combinations. They are fine for *generating* inputs.

## What We're NOT Doing

- Not testing STOMP, `MatchService`, clocks or views. This is a pure `MatchEngine` and catalog layer. Deadlines don't exist at this layer, so the Phase 3 deadline note does not apply.
- Not migrating `ComputerOpponentTests` or `PositionEvaluatorTests` to the shared helper. Only `MatchEngineTests` moves.
- Not changing card values, card texts or balance. The test expectations follow the card data, so a balance change needs no test edit.
- Not using `CharacterStats.of`, `legalMoves` output, `CardPricing` or any engine method to compute an expected value.
- Not fixing the cosmetic stress-to-hp F6 (the HEAL ability logs "+N" at full HP). It is not a rule break.
- Not adding a mutation-testing tool. Deliberate breaks are applied by hand, then reverted, as in Phases 1–3.

## Implementation Approach

1. **Groundwork first.** Phase 1 creates the shared test-source builder that every later phase needs and moves `MatchEngineTests` onto it, as a refactor that leaves the same tests green.
2. **Per-card tests.** Phases 2–3 add the per-card tests over the catalog. Phase 2 checks the normal effect, Phase 3 the limits. Both use one test-side **expected-outcome model**: a small per-kind switch that turns a card's data (cost, effects, ability) and a known starting position into expected numbers, written from the PRD and the effect table and not from engine code.
3. **Generated combinations.** Phase 4 runs that model over generated cards for the unused combinations.
4. **Seeded games.** Phase 5 adds the games, with their own rule checks between moves.
5. **Documentation.** Phase 6 documents the pattern.

**Red-first rule, for every test phase:** run each new case against the current code before trusting it. If a case fails because the engine breaks a rule (not because the test is wrong):

- keep the case;
- fix `MatchEngine` in the same phase;
- record the failing assertion in the commit body.

If the model and the engine disagree on a point the PRD and the archived decisions leave open, stop and ask; don't pick a side.

## Critical Implementation Details

- **The expected-outcome model must not drift into a second engine.** Keep it to plain arithmetic on a few numbers:
  - per player: HP, budget current/max, hand size, deck size, graveyard size;
  - per character: id → remaining health.

  Take every amount from `card.effects()` / `card.ability()`. Write the per-kind rules from the effect table (`context/archive/*event-cards*/plan.md:52-79`) and the PRD Business Logic (`context/foundation/prd.md:116-124`). Choose a starting position in which no rule interferes (see Phase 2), so that the effects simply add up and the model needs no ordering logic beyond list order.
- **Modifiers are judged by behaviour.** After playing a modifier card, perform the move that shows the effect and assert its result. Examples:
  - after `ATTACK +2`, an attack on the player lowers HP by base + 2, floored at 0;
  - after `GUARD`, an attack on the player is rejected;
  - after `TRAP`, the trapped character's attack is rejected.

  Seeing an enemy-side aura may need an end of turn first. Events tick at the start of their *owner's* turn (`MatchEngine.java:464-477`), so a duration ≥ 1 event is still active during the opponent's next turn.
- **Seeds.** Every seeded test names its seed in the `.as(...)` description (in Polish, per AGENTS.md), so a failure reproduces from the seed alone.

## Phase 1: Groundwork

### Overview

Give every rule test one shared way to build match states. Move `MatchEngineTests` onto it without changing what it asserts. Pin the rule constants to the PRD numbers, and make the event check read the catalog.

### Changes Required:

#### 1. Shared match-state builder

**File**: `src/test/java/com/example/itcardbrawl/game/MatchStates.java` (new)

**Intent**: Lift the private builders of `MatchEngineTests` into one package-private test-source helper, so rule tests share them. Add what the catalog tests need: building an instance from a real `Card`, and graveyard / active-events setters on the side builder.

**Contract**: A package-private final class with static factories, carrying over:

- `match(player, opponent)`, which builds turn 1 with PLAYER active, IN_PROGRESS, and a factory-like log;
- `side()`, `character(...)`, `event(...)`, `filler(...)`, `onBoard(...)`, `ability(...)`, `text(...)`, `endTurns(...)`, `assertIllegal(...)`;
- `SideBuilder` (`deck`, `hand`, `board`, `hp`, `budget`, `spent`, `build`).

New members:

- `instance(int id, Card card)`;
- `SideBuilder.budget(int current, int max)`, `graveyard(...)`, `activeEvents(...)`;
- one shared `MatchEngine ENGINE`.

The test faction `FACTION` moves here too. Behaviour of the moved builders is unchanged.

#### 2. Migrate MatchEngineTests

**File**: `src/test/java/com/example/itcardbrawl/game/MatchEngineTests.java`

**Intent**: Delete the private builders and use `MatchStates` (static imports). Assertions, test names and the test count stay the same.

**Contract**: No private builder or `SideBuilder` is left in the class. The test count is identical before and after; compare the surefire report counts.

#### 3. Pin MatchRules to the PRD numbers

**File**: `src/test/java/com/example/itcardbrawl/game/MatchRulesTests.java` (new)

**Intent**: Existing tests assert against `MatchRules.X`. This test fails when a rule constant changes, so a rule change is a deliberate, visible test edit.

**Contract**: Each constant is checked against a literal, with the source in the `.as(...)`:

- `MAX_HP` 30, `BUDGET_CAP` 10, `STARTING_BUDGET` 1, `BUDGET_PER_TURN` 1, `DECK_SIZE` 30 (PRD Business Logic, `prd.md:118-124`);
- `ABANDON_AFTER_TIMEOUTS` 3 (PRD FR-009);
- `HAND_LIMIT` 10, `BOARD_LIMIT` 5, `DRAW_PER_TURN` 1, `STARTING_HAND` 5 (first-full-match decisions, `context/archive/*first-full-match*/plan-brief.md`).

#### 4. Every catalog event has effects

**File**: `src/test/java/com/example/itcardbrawl/game/CardCatalogTests.java`

**Intent**: `everyEventHasEffects` takes every `EVENT` card from the loaded catalog instead of the 16 hard-coded ids.

**Contract**: The card source is every catalog card, through the same route Phase 2 uses (see Phase 2, item 1). Add a guard that the source yields at least the 16 event ids known today, so an empty source can't pass.

### Success Criteria:

#### Automated Verification:

- `MatchEngineTests` has no private builders left and runs the same number of tests as before the migration
- `MatchRulesTests` passes
- Deliberate break caught: changing `MatchRules.MAX_HP` to 31 fails `MatchRulesTests`
- Backend tests pass: `./mvnw -B verify`

**Implementation Note**: Pause for confirmation after this phase before proceeding.

---

## Phase 2: Each card does what its data says

### Overview

One parametrized test per catalog card. From a known position, play the card and check that it costs exactly its cost and that each effect or ability changes the numbers by exactly its amount. Modifiers are checked by the move that reveals them.

### Changes Required:

#### 1. Catalog card source

**File**: `src/test/java/com/example/itcardbrawl/game/CatalogCards.java` (new)

**Intent**: A single parameter source of every card in the loaded catalog, in or out of a deck, shared by Phases 1–4.

**Contract**:

- `static Stream<Card> all()` (or ids), read from the real `factions.json`. Use either the `CardPricingTests.realCards()` route (`CardPricingTests.java:38-48`) or `cardsOf` over every faction id. It must yield 31 cards today, `neu-daily-standup` included.
- Filters by data for the later phases: characters, events, cards with a given kind or ability.
- Each filtered source used by a test asserts it is non-empty, so an empty source can't pass silently.

#### 2. Expected-outcome model

**File**: `src/test/java/com/example/itcardbrawl/game/ExpectedOutcome.java` (new)

**Intent**: Turn a card's data plus a known starting position into the expected numbers after it is played. The model is written from the PRD and the effect table, never by calling engine code.

**Contract**:

- **Input:** the starting snapshot and the card. The snapshot holds, per side, HP, budget current/max, hand/deck/graveyard sizes, and each character's remaining health.
- **Output:** the expected snapshot.
- **Cost.** Current budget minus `cost` is applied first.
- **Immediate effects, applied in list order, per kind:**
  - `PLAYER_DAMAGE`: opponent HP − n.
  - `DAMAGE` / `HEAL` by scope:
    - `TARGET`: the chosen player or character;
    - `ENEMY_ALL`: the opponent's HP and the enemy board;
    - `ENEMY_BOARD`, `OWN_BOARD`, `ALL_BOARDS`: those characters;
    - `OWN_ALL`: own HP and own board.
  - Player heal is capped at 30. A character's heal is capped at its health.
  - `DRAW`: hand + n, deck − n.
  - `BUDGET_GAIN`: current = min(current + n, 10).
  - `BUDGET_MAX`: max = min(max + n, 10), current unchanged.
- **Character abilities:** `ON_PLAY_DAMAGE`: opponent HP − n; `HEAL`: own HP + n, capped at 30. Placement: board + 1, hand − 1.
- **Not in the model:** modifiers (Phase 2 item 4) and match endings (Phase 3).

#### 3. Per-card rule tests

**File**: `src/test/java/com/example/itcardbrawl/game/CardRulesTests.java` (new)

**Intent**: For every card, from the **reference position**, play it, then compare the resulting `Match` numbers with `ExpectedOutcome`. For TARGET events, run once per kind of legal target (own player, enemy player, own character, enemy character), choosing the concrete target from `legalMoves`. Each case also checks:

- unaffordable: with budget `cost − 1` the play is rejected and the `Match` is unchanged (`isEqualTo`);
- cards are conserved per side.

**Contract**:

- **Reference position** (built with `MatchStates`), PLAYER to move:
  - both players at HP 20;
  - PLAYER budget current = max = the card's cost, so it is exactly affordable. After paying, current is 0, and budget effects stay visible below the cap: e.g. `neu-coffee` 1/1 → 0/1 → 2/1;
  - hand: the card plus 2 fillers; decks of 5 fillers each;
  - each board has two ready characters whose health exceeds the largest damage amount in the catalog plus 1, and which carry no ability;
  - no active events.
- **Test shape:** `@ParameterizedTest(name = "{0}")` over `CatalogCards`, with Polish `.as(...)` texts naming the card id.
- **Oracle:** expected values come only from `ExpectedOutcome` (card data) and literals.

#### 4. Modifier and keyword behaviour per card

**File**: `src/test/java/com/example/itcardbrawl/game/CardRulesTests.java`

**Intent**: For each card that carries a modifier effect (`ATTACK`, `HEALTH`, `GUARD`, `RUSH`, `TRAP`) or a keyword ability (`GUARD`, `RUSH`, `OVERTIME`), play it, then perform the move that reveals the effect.

**Contract**, per kind (the amount comes from the card):

- **`ATTACK n` on a side:** an affected ready character attacks the other player; HP drops by max(0, base attack + n).
- **`HEALTH n`:**
  - n > 0: an affected character survives exactly base health − 1 + n damage from an attacker set up for it;
  - n < 0 (Phase 4 only): a character with health ≤ |n| is defeated at once.
- **`GUARD` (aura or keyword):** the other side's ready character can't attack the player (rejected), but can attack the guard.
- **`RUSH` (aura or keyword):** a character that entered this turn may attack. Without it, the same attack is rejected (control case).
- **`TRAP`:** the trapped character's attack is rejected, and it is not a legal attack target for the enemy.
- **`OVERTIME`:** after the owner's end of turn, opponent HP drops by 1 per `OVERTIME` character.
- **Duration:** after `duration` owner turns, the effect is gone; the same move gives the base result.

### Success Criteria:

#### Automated Verification:

- `CardRulesTests` runs one case per catalog card (31 today) and passes
- Deliberate break caught: HEAL ability arm made a no-op fails the `dev-senior` and `neu-rubber-duck` cases
- Deliberate break caught: `BUDGET_GAIN` capping at max instead of `BUDGET_CAP` fails the `neu-coffee` case
- Deliberate break caught: ATTACK modifier sign flipped in `CharacterStats` fails the `dev-friday-hotfix` case
- Backend tests pass: `./mvnw -B verify`

**Implementation Note**: Pause for confirmation after this phase before proceeding.

---

## Phase 3: Each card respects the limits

### Overview

Per card, wherever the rule applies (selected by data), put the card at the edge of a limit and check the PRD outcome.

### Changes Required:

#### 1. Limit tests per card

**File**: `src/test/java/com/example/itcardbrawl/game/CardLimitsTests.java` (new)

**Intent**: One parametrized test per rule, each over the cards whose data makes the rule apply.

**Contract**:

- **Killing hit** (every card that damages a player: `PLAYER_DAMAGE`, `DAMAGE` on `TARGET` player or `ENEMY_ALL`, `ON_PLAY_DAMAGE`):
  - the damaged player starts at exactly that amount of HP;
  - after the play the match is `FINISHED` with `new MatchResult(winner, HP_DEPLETED)`, and the loser's HP is ≤ 0. For a TARGET hit on the own player, the card's player loses;
  - for a multi-effect card, the effects after the killing one changed nothing: the remaining numbers equal the snapshot before them;
  - a second case starts one HP higher: the match stays `IN_PROGRESS` at HP 1.
- **Below zero:** from HP 1, the same damage leaves HP 1 − n (negative, not clamped).
- **Heal cap** (every card that heals a player): from 29 HP and from 30 HP, HP ends at 30.
- **DRAW:**
  - with a hand of 10, every drawn card goes to the graveyard and the hand stays 10;
  - with a deck shorter than n, the match ends `EMPTY_DECK` and the card's player loses;
  - with a deck of exactly n, the match stays in progress and the deck is 0.
- **Budget effects:** `BUDGET_GAIN` from current 9 ends at 10; `BUDGET_MAX` from max 10 stays 10 and current is unchanged.
- **Full board** (every character): with 5 own characters the play is rejected and the `Match` is unchanged.
- **Finished match** (every card): on a `FINISHED` match, playing it is rejected.
- **Turn-start rules, per catalog character placed on the board:** after the owner's next turn starts:
  - the character's damage is cleared;
  - the character can attack again;
  - the draw and budget growth follow the PRD (+1 max up to 10, refill).

### Success Criteria:

#### Automated Verification:

- `CardLimitsTests` passes, and each filtered source is non-empty
- Deliberate break caught: removing the heal cap in `changeHp` fails the heal-cap cases
- Deliberate break caught: `changeHp` not finishing at HP ≤ 0 fails the killing-hit cases
- Deliberate break caught: `drawOne` adding to a full hand fails the DRAW burn case (`dev-stackoverflow`)
- Deliberate break caught: the `break` after a finished match removed from the effect loop (`MatchEngine.java:355-357`) fails a multi-effect case
- Backend tests pass: `./mvnw -B verify`

**Implementation Note**: Pause for confirmation after this phase before proceeding.

---

## Phase 4: Unused effect combinations

### Overview

Generate one card for every (kind, scope) combination the catalog allows but no catalog card uses. Run it through the Phase 2 model and modifier checks, and the Phase 3 limits that apply.

### Changes Required:

#### 1. Generated combinations

**File**: `src/test/java/com/example/itcardbrawl/game/GeneratedCardRulesTests.java` (new)

**Intent**: Cover what a future card could use today without a test, and let the set shrink by itself when a real card adopts a combination.

**Contract**:

- **Source:**
  - all (kind, scope) pairs with `kind.acceptsScope(scope)`, minus those used by any `CatalogCards.all()` effect;
  - plus a negative `HEALTH` when no catalog card uses one.
  - Today this includes `OWN_ALL` (HEAL, DAMAGE if allowed), HEAL on `OWN_BOARD`/`ALL_BOARDS`, and modifiers on `TARGET`/`ALL_BOARDS`. The exact set is computed, not listed.
- **Generated card:** cost 1, duration 0 for immediate kinds and 1 for modifiers (the catalog rule, `CardCatalog.java:264-269`), and an amount accepted by `acceptsAmount`.
- **Checks:** the same reference position and the same `ExpectedOutcome` and modifier checks as Phase 2, reused from shared code, not copied. Also the Phase 3 killing-hit and heal-cap checks where the kind and scope make them apply.
- **Guard:** the source is non-empty today. If it ever becomes empty, the test is skipped by an assumption that says so. It never passes vacuously as "0 cases".

### Success Criteria:

#### Automated Verification:

- `GeneratedCardRulesTests` passes and its case names list each generated (kind, scope)
- Deliberate break caught: `OWN_ALL` heal skipping the player's HP fails its generated case
- Backend tests pass: `./mvnw -B verify`

**Implementation Note**: Pause for confirmation after this phase before proceeding.

---

## Phase 5: Seeded whole games with the real decks

### Overview

Play seeded games with random legal moves for both sides, real decks, and every faction pairing and starting side. After every move, check the universal rules with literals and zone counts, never with engine helpers.

### Changes Required:

#### 1. RandomPlayer for either side

**File**: `src/test/java/com/example/itcardbrawl/game/RandomPlayer.java`

**Intent**: Let both sides be random players.

**Contract**: Add a constructor taking the `Side`. The existing two-argument constructor keeps `Side.PLAYER`, so current callers are unchanged. Add a per-move callback, or expose single-move selection, so the game test can check the rules after *each* move, not only after each turn.

#### 2. Game rule checks

**File**: `src/test/java/com/example/itcardbrawl/game/CatalogGamesTests.java` (new)

**Intent**: Run seeded games and check these rules between every two consecutive states.

**Contract**:

- **Games:** cells are (PLAYER faction, OPPONENT faction) ∈ {dev, tst}² × starting side, with 25 seeds per cell (200 games). Start each game with `MatchFactory.create(...)` and `SeededRandom` (bounded at `BalanceSimulationTests.MAX_TURNS`-style 200 turns). The seed is in every `.as(...)`.
- **After every move**, each side has:
  - HP ≤ 30;
  - budget current ≤ 10 and max ≤ 10;
  - hand ≤ 10 and board ≤ 5;
  - deck + hand + board + graveyard + active events = 30, or 31 for the side that received the bonus card;
  - unique instance ids across both sides.
- **Endings:**
  - `FINISHED` with `HP_DEPLETED` ⇔ the loser's HP ≤ 0;
  - `EMPTY_DECK` ⇒ the loser's deck is empty and the loser was the side starting its turn;
  - while `IN_PROGRESS`, both HP are > 0.
- **At each turn start** (the active side changed):
  - the new active side's max = min(its max at the end of its previous turn + 1, 10) and current = max. The first turns are 1/1 for both;
  - its deck dropped by exactly 1. The hand grew by 1 if it was below 10 before the draw; otherwise it stays 10 (burn);
  - the starting side does not draw on turn 1.
- **After the game:** the match is `FINISHED` before the turn bound, and an `EndTurn` for either side is rejected.
- **Coverage:** across the whole run, every distinct deck card id was played at least once. Track plays by hand-to-board/active-events/graveyard moves of instances, not by the log.

### Success Criteria:

#### Automated Verification:

- `CatalogGamesTests` passes, every deck card id is played at least once across the run, and the class runs in under 5 s locally (surefire report time)
- Deliberate break caught: `startTurn` not refilling the current budget fails a turn-start check
- Deliberate break caught: a burned card dropped instead of moved to the graveyard fails the conservation check
- Existing `RandomPlayer` callers unchanged (`ComputerOpponentTests`, `BalanceSimulationTests` green)
- Backend tests pass: `./mvnw -B verify`

**Implementation Note**: Pause for confirmation after this phase before proceeding.

---

## Phase 6: Document the pattern

### Overview

Fill in test plan §6.5 so the next rule or card test follows this pattern, and record what Phase 4 taught.

### Changes Required:

#### 1. Cookbook §6.5 and notes §6.6

**File**: `context/foundation/test-plan.md`

**Intent**:

- Replace "TBD — see §3 Phase 4" in §6.5 with:
  - the reference tests;
  - a numbered recipe for a new rule or card test: `MatchStates` → `CatalogCards` source → reference position → `ExpectedOutcome` / behaviour move → limits → deliberate break;
  - "Other patterns": seeded games, generated combinations, the oracle rule.
- Append Phase 4 notes to §6.6, including any red-first finding.
- Set the §3 Phase 4 status to `complete` with its archive folder only when archiving (per the orchestrator). Leave it at its current value here.

**Contract**: The §6.5 heading text is unchanged and no "TBD" remains in it. §6.6 gets 2–3 lines for Phase 4, plus a "Phase 5 inherits" line only if something carries over. No other section changes.

### Success Criteria:

#### Automated Verification:

- §6.5 of `context/foundation/test-plan.md` no longer reads "TBD"

#### Manual Verification:

- A reader can add a test for a new card or a new effect kind by following §6.5 alone

---

## Testing Strategy

### Unit Tests:

- **Per card** (`CardRulesTests`, `CardLimitsTests`): exact cost, exact effect, modifier behaviour, limits at the edge. Parameter source: the catalog (31 cards today).
- **Generated cards** (`GeneratedCardRulesTests`): allowed but unused (kind, scope) combinations, computed from data.
- **Constants** (`MatchRulesTests`): pinned to PRD and archive literals.

### Integration Tests:

- **Seeded games** (`CatalogGamesTests`): real decks, both sides random, rule checks after every move, every deck card played.

### Manual Testing Steps:

1. For each deliberate break in the phase criteria, apply it, run `./mvnw -B test -Dtest=<Class>`, see it red, and revert.
2. Read one failing case's message: it names the card id (or the seed) and the rule in Polish.

## Performance Considerations

Per-card tests are pure in-memory engine calls. Seeded games are budgeted at under 5 s (200 games; the balance simulation runs 1000 in about 1.3 s, `BalanceSimulationTests.java:55-58`). The CI time added should stay within seconds.

## Migration Notes

The only existing tests touched are `MatchEngineTests` (builders moved, assertions unchanged), `CardCatalogTests.everyEventHasEffects` (source only) and `RandomPlayer` (additive constructor). No production code changes, unless a red-first case exposes a rule break.

## References

- Research: `context/changes/testing-rules-invariants-across-the-catalog/research.md`
- Test plan risk #6 and Phase 4: `context/foundation/test-plan.md:47,60,73`
- PRD Business Logic: `context/foundation/prd.md:114-124`
- Effect rules: `context/archive/*event-cards*/plan.md:52-79`
- Engine: `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:155-186,320-372,474-508,572-591`
- Builders to move: `src/test/java/com/example/itcardbrawl/game/MatchEngineTests.java:877-986`
- Parametrized style: `src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java:191`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Groundwork

#### Automated

- [x] 1.1 `MatchEngineTests` has no private builders left and runs the same number of tests as before the migration — 42c3272
- [x] 1.2 `MatchRulesTests` passes — 42c3272
- [x] 1.3 Deliberate break caught: changing `MatchRules.MAX_HP` to 31 fails `MatchRulesTests` — 42c3272
- [x] 1.4 Backend tests pass: `./mvnw -B verify` — 42c3272

### Phase 2: Each card does what its data says

#### Automated

- [x] 2.1 `CardRulesTests` runs one case per catalog card (31 today) and passes — 947659a
- [x] 2.2 Deliberate break caught: HEAL ability arm made a no-op fails the `dev-senior` and `neu-rubber-duck` cases — 947659a
- [x] 2.3 Deliberate break caught: `BUDGET_GAIN` capping at max instead of `BUDGET_CAP` fails the `neu-coffee` case — 947659a
- [x] 2.4 Deliberate break caught: ATTACK modifier sign flipped in `CharacterStats` fails the `dev-friday-hotfix` case — 947659a
- [x] 2.5 Backend tests pass: `./mvnw -B verify` — 947659a

### Phase 3: Each card respects the limits

#### Automated

- [x] 3.1 `CardLimitsTests` passes, and each filtered source is non-empty — 40545b4
- [x] 3.2 Deliberate break caught: removing the heal cap in `changeHp` fails the heal-cap cases — 40545b4
- [x] 3.3 Deliberate break caught: `changeHp` not finishing at HP ≤ 0 fails the killing-hit cases — 40545b4
- [x] 3.4 Deliberate break caught: `drawOne` adding to a full hand fails the DRAW burn case (`dev-stackoverflow`) — 40545b4
- [x] 3.5 Deliberate break caught: the `break` after a finished match removed from the effect loop (`MatchEngine.java:355-357`) fails a multi-effect case — 40545b4
- [x] 3.6 Backend tests pass: `./mvnw -B verify` — 40545b4

### Phase 4: Unused effect combinations

#### Automated

- [x] 4.1 `GeneratedCardRulesTests` passes and its case names list each generated (kind, scope) — 6bba8d3
- [x] 4.2 Deliberate break caught: `OWN_ALL` heal skipping the player's HP fails its generated case — 6bba8d3
- [x] 4.3 Backend tests pass: `./mvnw -B verify` — 6bba8d3

### Phase 5: Seeded whole games with the real decks

#### Automated

- [x] 5.1 `CatalogGamesTests` passes, every deck card id is played at least once across the run, and the class runs in under 5 s locally (surefire report time) — 68014c9
- [x] 5.2 Deliberate break caught: `startTurn` not refilling the current budget fails a turn-start check — 68014c9
- [x] 5.3 Deliberate break caught: a burned card dropped instead of moved to the graveyard fails the conservation check — 68014c9
- [x] 5.4 Existing `RandomPlayer` callers unchanged (`ComputerOpponentTests`, `BalanceSimulationTests` green) — 68014c9
- [x] 5.5 Backend tests pass: `./mvnw -B verify` — 68014c9

### Phase 6: Document the pattern

#### Automated

- [x] 6.1 §6.5 of `context/foundation/test-plan.md` no longer reads "TBD" — 9c36ba0

#### Manual

- [x] 6.2 A reader can add a test for a new card or a new effect kind by following §6.5 alone — 9c36ba0
