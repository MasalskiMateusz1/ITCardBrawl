<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Guided Tutorial Match

- **Plan**: context/changes/tutorial-mode/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: REVISE → SOUND after triage
- **Findings**: 1 critical, 1 warning, 1 observation

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | WARNING |
| Blind Spots | FAIL |
| Plan Completeness | PASS |

## Grounding
7/7 paths ✓, 5/5 symbols ✓ (`data-instance-id`, `app-zone-side`, status-panel `.budget`, `TurnTimedOut` → `MatchUpdates.timedOut`, sweeper `@Scheduled`), brief↔plan ✓, Progress↔Phase ✓

## Findings

### F1 — A step with no allowed move locks the player into a loss

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Phase 2 — §1 Script content, §2 Move gate
- **Detail**: End turn stays blocked until a step allows it, so a step with no allowed move forces three timeouts and an ABANDONED loss. The draft's round 3 attack step had no ready character: Junior died attacking the Guard, the unnamed Automation attack likely killed Full-stack, and the duck was trapped. The draft also failed its own HP-lead rule (opponent untouched at 20, player ~16).
- **Fix A ⭐ Recommended**: An empty step is skipped on the server, so End turn is always reachable; tested on a drifted board. Plus the draft is redone with named targets, a hero attack and a reachable round 3.
  - Strength: The player can never get stuck, even after board drift.
  - Tradeoff: A skipped step drops a lesson in the rare drift case.
  - Confidence: HIGH — follows from the draft cards and the RUSH rule (MatchEngine.java:300-303).
  - Blind spot: Exact numbers are left to the walkthrough test.
- **Fix B**: Fix the draft only.
  - Strength: Less code.
  - Tradeoff: Boards after timeouts are untested; a dead end still costs the match.
  - Confidence: MED.
  - Blind spot: Timeout combinations.
- **Decision**: FIXED (Fix A)

### F2 — Highlights inside child components can't be reached with class bindings

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Architectural Fitness
- **Location**: Phase 4 — §2 Highlights
- **Detail**: `.budget` lives inside the `app-status-panel` template (status-panel.html:22); match-table's class bindings can't reach it, and status-panel wasn't in the file list.
- **Fix**: A `highlightBudget` input on status-panel; host class bindings for `app-zone-side` and the opponent's `app-status-panel`.
- **Decision**: FIXED

### F3 — The prompt comes back while a tutorial is still in progress

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 3 — §3 Prompt dialog
- **Detail**: Play doesn't set the flag, so going back to the lobby with the browser's back button mid-tutorial re-prompts, and Play would restart the lesson.
- **Fix**: Don't open the prompt when `canResume()` is true; add a spec case.
- **Decision**: FIXED
