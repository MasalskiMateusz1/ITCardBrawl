# Rules invariants across the catalog — Plan Brief

> Full plan: `context/changes/testing-rules-invariants-across-the-catalog/plan.md`
> Research: `context/changes/testing-rules-invariants-across-the-catalog/research.md`

## What & Why

Test plan risk #6: a rules change could silently break some cards. HP clamping, budget growth, draw/burn on a full hand, the empty-deck loss or an event effect could stop holding for cards the hand-picked examples don't cover. This change proves the PRD rules hold for **every card in the catalog**. It is Phase 4 of the test rollout.

## Starting Point

- Every rule has an example test in `MatchEngineTests`, but only with invented cards, built by private helpers.
- The tests that loop over the whole catalog check data, pricing or balance, never rule behaviour per card.
- The engine enforces most rules in central helpers (`changeHp`, `drawOne`, the checks in `playCard`). Effects and abilities each have their own branch, and the two budget effects cap the budget inline.

## Desired End State

`./mvnw -B verify` runs, for each of the 31 catalog cards (read from the catalog, so new cards join automatically):

- an exact-outcome test: cost paid, and each effect or ability exactly as its data says;
- limit tests at the edge of each rule.

Generated cards cover the effect combinations the catalog allows but no card uses. Seeded whole games with the real decks check the universal rules after every move. The `MatchRules` numbers are pinned to the PRD, and test plan §6.5 has a recipe for the next card test.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Card set | Every catalog card (31, incl. off-deck `neu-daily-standup`) | New or off-deck cards are covered with no list to keep in sync | Plan |
| Oracle | Card data (cost, amounts) + PRD literals, from a known position | Checks exact effects and survives balance tuning; no engine helper computes an expected value | Plan |
| Modifiers | Judged by the next move's result (damage dealt, attack rejected) | Avoids `CharacterStats.of` as an oracle | Plan |
| Whole games | Yes: 200 seeded random-vs-random games, rules checked after every move | Catches turn-to-turn growth and card combinations that per-card setups miss | Plan |
| Bugs found | Red first; keep the case, fix `MatchEngine` in the same phase | Same habit as test-plan Phases 1–3 | Plan |
| Fixtures | New shared `MatchStates`; `MatchEngineTests` migrated, the other tests' helpers left | One builder for future rule tests | Plan |
| Extras | Catalog-driven `everyEventHasEffects`, generated unused combinations, `MatchRules` pinned to the PRD | Closes the neighbouring gaps found in research | Plan |
| Where the rules live | Central helpers plus per-kind branches; MatchEngine is the only state writer | Decides what a per-card test can catch | Research |

## Scope

**In scope:**
- `MatchStates` test helper, migration of `MatchEngineTests`, `MatchRulesTests`, catalog-driven event check
- Per-card exact-outcome and modifier tests; per-card limit tests
- Generated-card tests for unused (kind, scope) combinations
- Seeded whole-game rule checks (`RandomPlayer` for either side)
- Test plan §6.5 recipe and §6.6 notes
- A `MatchEngine` fix only if a red-first case exposes a real rule break

**Out of scope:**
- STOMP, `MatchService`, clocks, views
- Migrating the `ComputerOpponentTests` / `PositionEvaluatorTests` builders
- Card value, text or balance changes
- Mutation-testing tools
- The cosmetic stress-to-hp F6

## Architecture / Approach

Test-only, at the pure `MatchEngine` layer:

- `CatalogCards` yields every real card.
- `MatchStates` builds a reference position: both players at 20 HP, budget = cost, two sturdy characters per side.
- `ExpectedOutcome` turns the card's data into expected numbers with a small per-kind switch written from the PRD and the effect table.
- Modifier cards are checked by performing the move that reveals them.
- The same model runs over generated cards.
- `CatalogGamesTests` plays seeded real-deck games and checks the rules with literals and zone counts after each move.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Groundwork | Shared `MatchStates`, migrated `MatchEngineTests`, pinned constants, catalog event check | Refactor silently drops a test (guard: same test count) |
| 2. Each card does what its data says | One exact-outcome + modifier test per catalog card | `ExpectedOutcome` grows into a second engine |
| 3. Each card respects the limits | Killing hit, heal cap, draw burn/empty deck, budget cap, full board, finished match, per card | Filtered sources silently empty (guard: non-empty asserts) |
| 4. Unused effect combinations | Generated cards for allowed but unused (kind, scope) | Computed set mistaken for a fixed list |
| 5. Seeded whole games | 200 games, rules checked after every move, every deck card played | Runtime; turn-start bookkeeping with mid-turn `BUDGET_MAX` |
| 6. Document the pattern | Test plan §6.5 recipe, §6.6 notes | — |

**Prerequisites:** none beyond the current `main` test base; the research is done.
**Estimated effort:** ~3–4 sessions across 6 phases (Phases 2–3 are the bulk).

## Open Risks & Assumptions

- A red-first case may expose a real rule break; fixing it adds work inside the phase that found it.
- Assumes no catalog damage amount exceeds the reference characters' health − 1; the position derives health from the catalog's largest amount.
- If the model and the engine disagree on something the PRD and the archived decisions leave open, implementation stops and asks.

## Success Criteria (Summary)

- Changing a rule (heal cap, budget cap, burn, killing hit, an ability arm) turns a test red that names the affected card.
- A new card added to `factions.json` is covered without editing any test.
- `./mvnw -B verify` stays green, with only seconds added.
