<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Remaining screens on the prod-ui design system

- **Plan**: context/changes/ui-remaining-screens/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6, 7
- **Date**: 2026-12-04
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 7 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | WARNING |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

Success criteria evidence:
- Backend `./mvnw -B verify`: green.
- Frontend: 396 tests pass.
- Build: no budget warning.
- E2E (`npm run e2e:linux`): 78/78.
- Grep gates 2.4, 3.3 and 7.4: clean.
- CI on PR #6: green.
- Manual rows: confirmed by the user.

## Findings

### F1 — play-friend: an expiry timer outlives the screen and can navigate away from a match

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/play-friend/play-friend.ts:126, :190, :200
- **Detail**: `create()` and `restore()` subscribe without `takeUntilDestroyed`. When either request answers after the player has left `/play-friend`, `waitFor()` starts `setTimeout(leave('expired'))` for up to 15 minutes. The `onDestroy(clearExpiry)` hook has already run by then, so nothing clears the timer. It later navigates to `/?invite=expired` from any screen, including a match in progress.
- **Fix**: Pipe both requests through `takeUntilDestroyed(destroyRef)`, as the transport subscription at :108 already does.
- **Decision**: FIXED — `takeUntilDestroyed(destroyRef)` on create() and restore(); 2 specs (break-checked).

### F2 — join-match: any load failure tells the guest the invite no longer exists

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/join-match/join-match.ts:123-126
- **Detail**: `loadInvite` maps every non-401 error (500, network failure) to `notFound`. That sets `gone()`, hides the tiles and shows the "code no longer valid" footer. A brief backend failure looks like a dead invite.
- **Fix**: Use `notFound` only for a 404. Map other errors to a retryable load error, using an existing `join` message or a new i18n key.
- **Decision**: FIXED — only 404 → notFound; other errors → new `loadInviteFailed` (pl+en), page not marked gone; spec (break-checked).

### F3 — Rules copy hard-codes rule numbers

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: frontend/src/app/i18n/pl.ts:232-245 (and en.ts)
- **Detail**: The plan (Phase 6) says "Rule numbers render from the response only; the SPA has no literal rule numbers here." The copy still writes "rośnie o 1", "Dobierasz 1 kartę" and "w 1. turze budżet 1/1". `MatchRules.DRAW_PER_TURN` exists but `RulesView` doesn't serve it, and the first-turn budget has no served constant. Separately, `startingHand` is served but never shown.
- **Fix A ⭐ Recommended**: Add `drawPerTurn`, the budget growth step and the first-turn budget to `RulesView` from `MatchRules`, and pass them into the i18n functions.
  - Strength: Restores the plan's single source of truth; the backend test already pins `RulesView` values against `MatchRules`.
  - Tradeoff: A backend change, a contract change and spec updates for 3 small numbers.
  - Confidence: HIGH — follows the existing `maxHp`/`handLimit` path exactly.
  - Blind spot: Whether the budget growth and first-turn budget are named constants in `MatchRules` or inline literals in the engine.
- **Fix B**: Accept the literals, record the exception in the plan, and drop the unused `startingHand`.
  - Strength: No code change; these numbers are structural ("one card per turn") and unlikely to be tuned.
  - Tradeoff: If the engine changes, the Rules page goes stale silently.
  - Confidence: MED — depends on how stable these rules really are.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A — new `MatchRules.STARTING_BUDGET` / `BUDGET_PER_TURN` used by MatchFactory/MatchEngine; RulesView serves startingBudget, budgetPerTurn, drawPerTurn; copy takes them (and now shows startingHand); backend + SPA specs; rules baseline re-pinned (footnote only).

### F4 — The SPA re-sorts the Rules keywords

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architecture
- **Location**: frontend/src/app/rules/rules.ts:26-32, :126-130
- **Detail**: A client-side `KEYWORD_ORDER` reorders `keywords` to match the artboard, but the plan says "`dl` from `keywords`" in enum order. This is presentation policy in a deliberately thin SPA (AGENTS.md: "Keep the SPA thin").
- **Fix**: Order the `AbilityKeyword` constants as the artboard shows them, or have `RulesController` serve that order, and delete `KEYWORD_ORDER` (update the spec at :149).
- **Decision**: FIXED — RulesController.KEYWORD_ORDER serves the artboard order; SPA sort removed; spec proves the SPA keeps the API order.

### F5 — Dead code on the Rules screen

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: frontend/src/app/rules/rules.ts:~112 (`legendNumbers`); frontend/src/app/rules/rules.html (no `<main>`)
- **Detail**: `legendNumbers` is unused, because the template hard-codes the seven legend `<li>`. `/rules` has no `<main>` landmark, while every other screen has one.
- **Fix**: Delete `legendNumbers` and wrap the Rules page in `<main>`.
- **Decision**: FIXED — legendNumbers removed; rules content wrapped in `<main class="content">` (layout unchanged); spec.

### F6 — join-match shows every 400 as "your own code"

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/join-match/join-match.ts:154-171; src/main/java/com/example/itcardbrawl/api/InviteController.java
- **Detail**: `InviteController` also answers 400 for an unplayable or unknown faction. The SPA labels all 400s `ownCode`.
- **Fix**: Return 409/422 or a reason body for the own-code case, or fall back to the generic `join` message.
- **Decision**: FIXED — own code is `OwnInviteException` → 422; SPA maps 422 → ownCode, 400 → generic join message; backend + SPA specs (break-checked).

### F7 — Rematch picker keeps the old language after a switch

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/rematch/rematch.ts:37-47
- **Detail**: The faction-loading effect doesn't read `language()`. The board has a language switch, so faction names in an open picker stay in the old language. Every sibling screen refetches.
- **Fix**: Read `languageService.language()` inside the effect.
- **Decision**: FIXED — faction effect reads `language()` (selection reset split into its own effect); spec (break-checked).

### F8 — Prettier check fails on 8 changed files

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: rematch/rematch.{ts,html,spec.ts}, resign/resign.html, match-table.{html,spec.ts}, game/game.service.ts, e2e/pvp.spec.ts
- **Detail**: `npx prettier --check` fails, which breaks the AGENTS.md Prettier rule. Example: `f =>` without parentheses and one-line `{ a; b; }` bodies in rematch.ts.
- **Fix**: `npx prettier --write` on those files.
- **Decision**: FIXED — `prettier --write` on the 8 files and every file touched in triage; `--check` clean.

### F9 — Literal px added to board CSS on this branch

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: match-table/match-table.css (2× `border: 1px`), match-table/status-panel/status-panel.css (`.faction-name` 12px), ui/card/card.css (`.stat` ±8px, moved from `.compact`)
- **Detail**: AGENTS.md says "No literal … px values in component CSS". `--border-thin` already exists for the borders.
- **Fix**: Use `--border-thin`, and add role tokens for the 12px label and the stat-badge offset.
- **Decision**: FIXED — `--border-thin`, new tokens `--text-caption` and `--stat-badge-overhang`; pixels unchanged (e2e 78/78).

### F10 — play-friend/join rework beyond the plan; documentation is stale

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: context/changes/ui-remaining-screens/state-matrix.md (Not covered); frontend/src/app/ui/faction-picker/faction-picker.ts:4-8
- **Detail**: The plan's Phase 4 §3 only gave `/play-friend` and `/join/:code` a header. They became faction-tile screens and the invite carries the host faction (accepted during implementation). The matrix footer still says "only a header". The faction-picker javadoc still lists new-match, invite and join, but only rematch uses it.
- **Fix**: Update the matrix footer and the faction-picker javadoc to the current state.
- **Decision**: FIXED — state-matrix footer and faction-picker javadoc updated.
