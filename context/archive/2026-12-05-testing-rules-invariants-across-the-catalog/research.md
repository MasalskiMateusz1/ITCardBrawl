---
date: 2026-12-05T11:50:48+01:00
researcher: Claude (Opus 5.5)
git_commit: 31398ce7cb63fbf22d0cfe5e8d0640f662f1dc7c
branch: test-plan-phase-1
repository: a-cards (ItCardBrawl)
topic: "Rules invariants across the catalog: do the PRD rules hold for every card, and how can a test prove it?"
tags: [research, testing, game, match-engine, card-catalog, test-plan-phase-4]
status: complete
last_updated: 2026-12-05
last_updated_by: Claude (Opus 5.5)
---

# Research: Rules invariants across the catalog

**Date**: 2026-12-05T11:50:48+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: 31398ce7cb63fbf22d0cfe5e8d0640f662f1dc7c (working tree has uncommitted edits to `context/foundation/test-plan.md` only; no code edits)
**Branch**: test-plan-phase-1
**Repository**: a-cards (ItCardBrawl)

## Research Question

Test plan §3 Phase 4 / risk #6 (`context/foundation/test-plan.md:47,60,73`): "A rules change silently breaks some cards: HP clamping, budget growth, draw/burn on a full hand, empty-deck loss or an event effect stops holding for cards the examples do not cover." The risk guidance asks research to ground:

1. Where the catalog is loaded for tests.
2. Which rules are enforced centrally vs. per card (per effect kind / ability).
3. Existing game test fixtures.

It also asks research to challenge "The existing game tests already cover the rules". The anti-pattern to avoid is expected values computed with the engine's own helpers.

## Summary

- **Every rule has an example test, but none uses a real card.** All rule tests in `MatchEngineTests` use invented cards built with private helpers (`FACTION = new Faction("test", …)`, `MatchEngineTests.java:33`; builders `:879-985`). Tests that loop over the whole catalog check data validity (`CardCatalogTests`), pricing (`CardPricingTests:58,72`) or balance outcomes (`BalanceSimulationTests:104`, `ComputerOpponentTests:56`). None checks rule behaviour per card. Real cards appear in rule-like assertions only incidentally, in `api/MatchViewTests` (about 10 of 31 ids). The claim "the existing game tests already cover the rules" is **partly refuted**: the rules are covered, the catalog is not.
- **The rules are mostly enforced centrally.** `MatchEngine` is the only code that changes match state.
  - Every player HP change goes through one method, `State.changeHp` (`MatchEngine.java:574-585`). Heal is capped at `MAX_HP`, damage has no floor, and HP ≤ 0 finishes the match.
  - Every draw (turn start and the DRAW effect) goes through `drawOne` (`:493-508`): an empty deck means an EMPTY_DECK loss, a hand of 10 or more burns the card.
  - Cost against budget is checked once in `playCard` (`:326`) and `canPlay` (`:115-118`); the board limit at `:333` / `:117`.
  - Turn budget growth is in `startTurn` (`:486-488`).
  - Dispatch is **per kind**: event effects use a switch in `applyEffect` (`:162-185`), abilities a switch in `playCard`. The two budget effects clamp inline, each in its own way (`:171-181`): there is no shared budget helper.
- **Consequence for the test design.** One check per card cannot all look the same. Most invariants hold structurally because they share a helper: the HP cap, HP ≤ 0 ends the match, burn, the empty-deck loss. A whole-catalog test therefore protects mainly against a future change that routes some kind or ability *around* those helpers, or changes a per-kind branch. Test those properties directly for every card. Do not restate the formula.
- **Catalog facts.**
  - 31 card ids, 2 playable decks of 30 (10 faction cards ×2 plus 10 neutral ×1).
  - All 11 `EffectKind` values and all 5 `AbilityKeyword` values are used by at least one card.
  - `neu-daily-standup` is in the catalog but deliberately in no deck (pinned by `CardCatalogTests.java:106-108`).
  - The catalog is validated at load time. An invalid file stops startup (`GameConfig.java:19-22`, `CardCatalog.java:85-86`).
- **Infrastructure is ready.** `@ParameterizedTest` is already on the test classpath and in use (`api/PvpSyncContractTests.java:45,191`, `api/InviteControllerTests.java:176,199`); no game test uses it yet. Tests load the real catalog with `CardCatalogLoader.load(JsonMapper.builder().build(), new ClassPathResource(CardCatalogLoader.CATALOG_LOCATION))`. `new MatchEngine()` is stateless, and match state can be built directly from records.
- **No open known bug about a card behaving wrongly.** All rules-related review findings in the archive are FIXED, except one cosmetic SKIPPED item (stress-to-hp F6, HEAL ability logs "+N" at full HP).

## Detailed Findings

### 1. Where each rule is enforced (central vs. per kind)

| Rule | Enforcement | Central? | Notes / bypass risk |
|---|---|---|---|
| Start at 30 HP | `MatchFactory.java:96` (`MatchRules.MAX_HP`, `MatchRules.java:21`) | yes | — |
| Heal capped at 30; damage unbounded; HP ≤ 0 loses | `State.changeHp` (`MatchEngine.java:574-585`) | yes. Callers: PLAYER_DAMAGE `:163`, DAMAGE on a player `:201`/ENEMY_ALL `:209`, HEAL on a player `:242`/OWN_ALL `:250`, ON_PLAY_DAMAGE `:376`, HEAL ability `:380`, attack on a player `:407`, OVERTIME `:441` | The comment at `:572` states it is "the only place that changes a player's HP". With hand-built HP above 30, a heal *lowers* it to 30 (unreachable from real play). |
| Cost ≤ current budget; cost subtracted | `playCard` `:326-327`, `:344`; `canPlay` `:115-118` | yes, for both card types | The cost range 1–10 is checked only at catalog load (`CardCatalog.java:187-189`). |
| Budget growth +1 up to 10, refill | `startTurn` `:486-488`; start values `MatchFactory.java:95-96` | yes | — |
| BUDGET_GAIN / BUDGET_MAX | inline in `applyEffect` `:171-176` / `:177-181` | **per kind** | BUDGET_GAIN caps *current* at `BUDGET_CAP`, not at max, so current can exceed max (e.g. 3/3 + 2 → 5/3), by design ("this turn"). BUDGET_MAX caps max at 10 and leaves current unchanged. |
| Draw at turn start; burn on full hand; empty deck loses | `drawOne` `:493-508`, called at `:481` (turn start) and `:166-170` (DRAW effect) | yes | The starting side does not draw on turn 1 (the factory state is already the start of turn 1). Starting hand 5 (+ the bonus card for the second side, `MatchFactory.java:63`) is not checked against `HAND_LIMIT`. |
| Match end | `finish` `:587-591`, called from `changeHp`, `drawOne` and `forfeit` only | yes | `finish` does not check whether the match is already finished. Each caller guards instead (`:167`, `:210`, `:355`, `:442`, `:482`, `defeatCharacters`). A new kind or scope must keep that guard. |
| Board limit 5 | `:333`, `:117` (`MatchRules.java:37`) | yes | — |
| Attack readiness, once per turn, Guard, trap | `canAttack` `:300-303`, `markAttacked` `:405,423`, guard `:402,418`, trap `:415` | yes | — |
| Character death | `defeatCharacters` `:279-294` (damage ≥ effective health, `CharacterStats.java:62`) after each effect `:354`, after registering an event `:365`, after attacks `:430`, after expiry `:478` | yes | The `:365` call is what kills a character brought to 0 by a negative HEALTH aura. |
| Modifiers ATTACK/HEALTH/GUARD/RUSH/TRAP | no-op on play `:182-184`; applied through `CharacterStats.of` (`CharacterStats.java:15-45`) | central (aura) | Attack floored at 0 (`:43`); health not floored. |
| Multi-effect order | `playCard` loop `:348-358`: effects run in list order, then the sweep, then stop on finish; a TARGET effect whose character died is skipped (`:349-352`) | yes | — |

Simultaneous zero HP is impossible with current kinds. No single call damages both players, and a multi-effect card stops at the first finish (`:355-357`). A self-hit is possible: TARGET DAMAGE may target the own player (`EffectKind.java:98`, `MatchEngine.java:138-141`), and then the card's player loses.

### 2. Catalog content (`src/main/resources/game/factions.json`)

- Top-level settings: `secondPlayerBonus: "neu-rubber-duck"` (`:2`), `rulesExample: "tst-manual"` (`:3`). Playable factions `developers`, `testers`; `neutral` is a shared pool.
- 31 distinct card ids (grep of `dev-|tst-|neu-` ids in the file). Each deck is 10 faction cards ×2 plus 10 neutral ×1 = 30 (`:61-105`). 15 events per deck (`CardCatalogTests.java:100-101`).
- Cards that touch a player's HP:
  - PLAYER_DAMAGE: `tst-vague-bug-report` 4, `neu-deadline` 6 (and the off-deck `neu-daily-standup` 1)
  - DAMAGE TARGET, which can hit either player: `dev-force-push` 3, `tst-edge-case` 4
  - ENEMY_ALL: `tst-production-bug` 3
  - HEAL TARGET, either player: `dev-works-on-my-machine` 4
  - ON_PLAY_DAMAGE abilities: `dev-tech-lead` 4, `tst-intern` 1, `tst-performance` 3, `neu-project-manager` 3, `neu-client` 5
  - HEAL abilities: `dev-senior` 3, `neu-rubber-duck` 2
  - OVERTIME: `tst-automation`, `neu-devops`
- Budget: `neu-coffee` (BUDGET_GAIN 2), `neu-sprint-planning` (BUDGET_MAX 1 + RUSH OWN_BOARD). Draw: `dev-stackoverflow` (DRAW 2), `neu-daily-standup` (off-deck). No card discards or adds to a hand directly.
- Multi-effect cards: `dev-legacy-refactor`, `neu-sprint-planning`, `neu-requirements-change`, `neu-daily-standup`.
- Combinations that the catalog validation allows but no card uses:
  - scope `OWN_ALL`
  - HEAL on OWN_BOARD/ALL_BOARDS
  - ATTACK/HEALTH/GUARD/RUSH on TARGET
  - a negative HEALTH
  - ALL_BOARDS for anything but DAMAGE

  Costs 8 and 9 are unused; cost 10 = `BUDGET_CAP`.
- What the catalog checks at load (`CardCatalog.java`):
  - cost 1–10 (`:187-190`)
  - character attack/health 1–10 and the ability amount (`:201-224`)
  - event duration 0–5 and its effects, scope and amount (`:226-261`; allowed scopes in `EffectKind.java:58-65`)
  - modifiers need duration > 0 and vice versa (`:264-269`)
  - decks: 30 cards, 1–2 copies (`:349-397`)
  - `secondPlayerBonus` neutral (`:283-298`)

  All errors are collected, then thrown (`:85-86`).

### 3. Existing test coverage and fixtures

- **Catalog in tests:**
  - A static `CATALOG` loaded with `CardCatalogLoader.load(...)`: `MatchFactoryTests:21`, `MatchServiceTests:25`, `ComputerOpponentTests:29`, `BalanceSimulationTests:43`, `FxTimingsTests:21`, `TurnDeadlineSweeperTests:25`, `CardCatalogTests:84,113,154,618`, `api/MatchViewTests:50`, `api/MatchLogFormatterTests:28`.
  - `CardPricingTests.realCards()` (`:38-48`) returns every card, including ones in no deck.
- **Fixtures for rule tests:** private to `MatchEngineTests`:
  - `match(player, opponent)` `:892` (turn 1, PLAYER active, IN_PROGRESS)
  - `character(...)` `:901`, `event(...)` `:906/:912`, `filler(firstId, n)` `:917`, `onBoard(...)` `:921`, `ability(...)` `:925/:929`
  - `SideBuilder` `:937` (default hp `MAX_HP`, budget 0)
  - `endTurns(match, n)` `:883`, `assertIllegal` `:879`

  Similar private builders exist in `ComputerOpponentTests:481-526` and `PositionEvaluatorTests:160-180`. Nothing is shared.
- **Rule → example test (all with invented cards unless noted):**
  - Start HP: `MatchFactoryTests.factoryStartsBothSidesAtMaxHp` `:127` (real deck)
  - Heal cap: `MatchEngineTests` `:158,:382,:393,:404,:176`
  - HP < 0 ends the match: `:355` (−3), `:256`, `:370`, `:272`, `:429`
  - Unaffordable rejected: `:51`, `:712`
  - Starting budget: `MatchFactoryTests` `:172,:183` (real decks)
  - Budget growth: `:464` (only 0→1), `:479` (cap), `:807` (effects at cap); no middle step with a partly spent budget
  - Burn: `:634`, `:234`
  - Empty deck: `:648`, `:234`
  - Board limit: `:60`, `:734`
  - Attack and death: `:289,:303,:315,:329,:342,:451,:762`
- **Effect and scope combinations without a test:** ALL_BOARDS for ATTACK/HEALTH/GUARD/RUSH, ATTACK on ENEMY_BOARD alone (only inside `:272`, which ends first), GUARD/RUSH on TARGET. Every combination used by real cards has at least one invented-card test of its kind and scope.
- **Whole-catalog tests that exist (none about rule behaviour):**
  - `CardCatalogTests.realCatalogLoads` `:83` (deck shape)
  - `everyEventHasEffects` `:112-125`: a **hard-coded list of 16 ids**, so a new event is not covered
  - enum-description loops `:129,:576,:677`
  - `CardPricingTests` `:58,:72` (price tolerance / dominance)
  - `BalanceSimulationTests:104`: 1000 + 200 AI matches; every match finishes before turn 200, win rates 40–60%, p90 time
  - `ComputerOpponentTests:56`: AI ≥ 80% vs a random player

  The simulations touch cards only indirectly; rarely played cards and the off-deck `neu-daily-standup` get no rule check.
- **CI:** `BalanceSimulationTests` runs in every `./mvnw -B verify`: no `@Tag`/`@Disabled` in `src/test`, no surefire config in `pom.xml`, CI runs `verify` (`.github/workflows/ci.yml:31`).
- **Oracle problem in existing tests:**
  - `MatchEngineTests` uses `MatchRules` constants as expected values (`MAX_HP` `:165,:389`; `BUDGET_CAP` `:191,:483,:818`; `HAND_LIMIT` `:641`). If a constant changes, these tests follow it. `MatchFactoryTests:131` pins both `MAX_HP` and the literal 30.
  - `api/MatchViewTests` derives playable/target flags from `new MatchEngine().legalMoves(...)` (`:173,:204`).
  - `CardPricingTests` and `PositionEvaluatorTests` restate their own formulas; they are not rule tests.

### 4. Entry points a whole-catalog test can use

- `new MatchEngine()` (stateless). Public methods: `apply(Match, Side, Move)` `:25`, `resign` `:48`, `abandon` `:58`, `legalMoves(Match, Side)` `:78`. Everything else is private, so a card is applied through `apply(..., new Move.PlayCard(instanceId, target))` (`Move.java:8`), with `Target.Character(int)` / `Target.Player(Side)` (`Target.java:6,9`). The target must be null unless an effect has TARGET scope (`MatchEngine.java:338`).
- **State built directly:**
  - `new Match(UUID, turnNumber, activeSide, player, opponent, status, result, log)` (`Match.java:12`)
  - `new MatchSide(faction, deck, hand, hp, budgetCurrent, budgetMax, board, graveyard, activeEvents)` (`MatchSide.java:9`)
  - `new CardInstance(int, Card)`, `new BoardCharacter(instance, damage, enteredThisTurn, attacked)`, `new ActiveEvent(...)`

  Records do not validate, so any precondition (HP 28, full hand, empty deck, budget 7/7) can be set up.
- `legalMoves` gives the legal targets for an event, so a test does not have to work out each card's target. It is engine output: use it to *choose* a move, never as the expected value.
- Real starting state: `new MatchFactory(CardCatalog, RandomGenerator).create(...)` (`MatchFactory.java:22,32,47`) with `SeededRandom` (test sources).

## Code References

- `src/main/java/com/example/itcardbrawl/game/MatchRules.java:16-37` - DECK_SIZE 30, STARTING_HAND 5, MAX_HP 30, BUDGET_CAP 10, STARTING_BUDGET 1, BUDGET_PER_TURN 1, DRAW_PER_TURN 1, HAND_LIMIT 10, BOARD_LIMIT 5
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:162-185` - per-kind effect switch (budget clamps inline at `:171-181`)
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:320-372` - `playCard`: cost, board limit, target check, effect loop, duration
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:474-491` - `startTurn`: expiry sweep, draw, budget growth, attack reset
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:493-508` - `drawOne`: empty deck → loss; full hand → burn
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:574-591` - `changeHp` and `finish`
- `src/main/java/com/example/itcardbrawl/game/MatchFactory.java:63,90-96` - bonus card, starting hand, starting HP/budget
- `src/main/java/com/example/itcardbrawl/game/CardCatalog.java:85-86,187-397` - load-time validation
- `src/main/resources/game/factions.json:2,50,61-105` - bonus card, off-deck `neu-daily-standup`, decks
- `src/test/java/com/example/itcardbrawl/game/MatchEngineTests.java:879-985` - private fixtures to extract or copy
- `src/test/java/com/example/itcardbrawl/game/CardCatalogTests.java:106-125` - off-deck pin; hard-coded event list
- `src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java:191` - existing `@ParameterizedTest` style

## Architecture Insights

- **Central helpers vs. per-kind branches.** The invariants worth asserting per card fall into two groups.
  - *Structural*, through a shared helper: the HP cap and HP ≤ 0 → finish (`changeHp`), burn and empty-deck loss (`drawOne`), cost and board limit (`playCard`).
  - *Per-branch*: the budget effects, each effect kind's scope handling, each ability's switch arm.

  Today a whole-catalog test catches a regression in a per-branch path, or a future card or kind that bypasses a helper.
- **Oracle without the engine's helpers.** The rule itself is the oracle, as literals from the PRD (30 HP, 10 budget cap, hand 10). Alternatively, use properties that need no arithmetic from the engine:
  - after any play, every HP ≤ 30
  - the side at HP ≤ 0 has lost and the match is FINISHED
  - budget current decreased by exactly the card's cost before effects
  - hand size never exceeds 10, deck + hand + graveyard + board + active events is conserved per side
  - a FINISHED match rejects every move

  Per-card amounts can be read from the card's *data* (`effect.amount()`, `ability.amount()`, `cost()`). That is input, not engine output. Using `CharacterStats.of` or `legalMoves` to compute an expected value would repeat the anti-pattern.
- **Deck vs. catalog scope.** The risk says "every card in both faction decks". `CardPricingTests.realCards()` also covers `neu-daily-standup` (off-deck). The planner must choose which set the parameter source uses (see Open Questions).
- The PRD states only the Business Logic rules (`context/foundation/prd.md:116-124`: 30 HP, heal cap, cost 1–10, budget 1/1 vs 0/0, +1 up to 10, refill, HP ≤ 0 or empty-deck draw loses, negative HP shown, 30-card decks). Hand limit/burn, board limit 5 and attack rules come from archived plan decisions (first-full-match `plan-brief.md:22,29,31`, `plan.md:53-57`) and `MatchRules`, not from an FR.

## Historical Context (from prior changes)

- `context/archive/*first-full-match*/plan-brief.md:29` - hand limit 10; a card drawn with a full hand is burned (user decision). Supported by `MatchEngine.java:500-502`.
- `context/archive/*first-full-match*/plan.md:53-55` - end-of-turn order (OVERTIME → clear damage → switch → event tick → draw → budget); no draw on the starting side's turn 1; every move rejected after FINISHED. Supported (`MatchEngine.java:474-491`, `:26`).
- `context/archive/*event-cards*/plan.md:52-79` - effect table; effects in list order with a sweep and end check after each; a dead target is skipped; DRAW shares `drawOne`. Supported (`MatchEngine.java:348-358`, `:166-170`).
- `context/archive/*event-cards*/reviews/impl-review.md:107-115` - F7 (log after MatchEnded) FIXED; the guards are listed above. Supported.
- `context/archive/*stress-to-hp*/plan.md:51,90` - single `changeHp`, heal-only cap, no floor at 0. Supported (`MatchEngine.java:572-585`). Review F6 (HEAL ability logs "+N" at full HP) SKIPPED. Still cosmetic, not re-verified here.
- `context/archive/*resource-to-budget*/plan-brief.md:22` - rename only, mechanics unchanged; review F1 fixed the BUDGET_GAIN description ("this turn"). Consistent with current-above-max behaviour.
- `context/archive/*full-faction-decks-balance*/` - ids and texts kept, values tuned; the balance gate is the AI-vs-AI simulation (40–60%); pricing enforced by `CardPricingTests`. No rules-per-card finding open.
- `context/foundation/test-plan.md:231` - Phase 3 note: a card play extends the turn deadline. This matters only if a Phase 4 test goes through `MatchService` with a clock; the pure `MatchEngine` route has no deadline.

## Related Research

- `context/archive/*full-faction-decks-balance*/research.md` - pricing and balance (estimate of 26th draw around turn 52, not run).
- `context/archive/2026-12-04-testing-time-driven-endings/` - Phase 3 (clock patterns, test-plan §6.4).

## Open Questions

1. **Parameter set:** cards in the two decks (30 slots, 20 distinct ids per deck, 30 distinct across both), or every catalog card including the off-deck `neu-daily-standup` (31)? The risk text says "both faction decks"; `CardPricingTests.realCards()` covers all 31.
2. **Which invariants per card.** The minimum that matches risk #6 is HP cap, HP ≤ 0 → finished, cost/budget, budget growth and effect caps, draw/burn/empty deck, and "an event effect still does what its data says". The planner should decide whether per-kind expectations (e.g. DAMAGE TARGET 3 lowers the target by exactly 3 from a known HP) are literal-from-card-data or property-only.
3. **Shared fixtures:** extract the private `MatchEngineTests` builders into a test-source helper, or copy them (the Phase 1 recipe copies helpers)?
4. **Uncovered allowed combinations** (OWN_ALL, HEAL on boards, modifiers on TARGET/ALL_BOARDS, negative HEALTH): out of scope for a catalog test (no card uses them). A separate generated-card test is an option, not a requirement of risk #6.
5. **`everyEventHasEffects`** uses a hard-coded id list. The planner can decide whether Phase 4 replaces it with a catalog-driven source.
