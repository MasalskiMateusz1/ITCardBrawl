<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Guided Tutorial Match Implementation Plan

- **Plan**: context/changes/tutorial-mode/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-06
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | WARNING |
| Safety & Quality | PASS |
| Architecture | WARNING |
| Pattern Consistency | WARNING |
| Success Criteria | WARNING |

Automated gates at HEAD: `./mvnw -B verify` 664 tests green; `npx ng test --watch=false` 37 files / 487 tests green; `npm run build` passes (the initial-bundle budget warning was already there before this change; now 518.93 kB against a 500 kB budget); `npm run e2e:linux` 88 passed. Security: `POST /api/matches/tutorial` is authenticated and CSRF-protected; highlights and params never read the opponent's hand or deck; no XSS paths. The `settle` loop always terminates on the round's END_TURN step or FAREWELL.

## Findings

### F1 — Plan and Progress no longer describe the untimed tutorial

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence / Success Criteria / Scope Discipline
- **Location**: context/changes/tutorial-mode/plan.md (lines 37, 60, 85, 87, 206, 251, 256-271, 296, 487, 500, 512; Progress 2.3, 4.8)
- **Detail**: In phase 4 the user approved making the scripted turns untimed (`TutorialScript.timed`, `MatchService.deadline`, `MatchView.withoutTimeLimit`). The plan still says "No change to the turn timer or abandonment" and still describes timeout carry-over. Progress 2.3 points at timeout tests that dad37c7 replaced, and 4.8 describes a timed-out turn mid-step, which can no longer happen. The plan also contradicts itself on step key naming (Phase 2: lower camel case; Phase 4 and the code: the enum names). Small unplanned additions are not recorded either: the coach heading with a `round` param, the `--color-highlight-glow` pulse, the in-flight flag on the lobby entry, and `dialog-test-helper.ts`, which the plan treated as existing but which was created new.
- **Fix**: Append an "Addendum (2026-12-06): untimed scripted turns" section to plan.md. It records the decision and its reason (OVERTIME on passed turns and abandonment could lose the lesson), the replaced tests, the new meaning of 4.8, the key-naming resolution and the small extras. Phase blocks stay untouched.
  - Strength: The plan stays the source of truth for /10x-archive and future readers, and nothing already built is lost.
  - Tradeoff: The original phase text stays, so readers have to read the addendum too.
  - Confidence: HIGH — the deviation is user-approved; only the record is missing.
  - Blind spot: None significant.
- **Decision**: FIXED — addendum appended to plan.md (before Progress)

### F2 — Timeout carry-over is now dead code

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architecture
- **Location**: src/main/java/com/example/itcardbrawl/game/TutorialScript.java:284, :329-330; MatchService.java `endTurn`/`opponentTurn` (`roundComplete`); frontend/src/app/match-table/match-table.ts `endTurnIfTimeUp` (~1928)
- **Detail**: With no deadline during the script and End turn gated to end-turn steps, these paths can't be reached in production:
  - the branch of `TutorialScript.endTurn` that handles ending the turn on a non-end-turn step;
  - the incomplete-round pass in `opponentRound` (`roundComplete == false`, END_NO_GAIN only);
  - the SPA's countdown-zero skip on a blocked step.

  Nothing tests the pass any more. The SPA spec reaches its branch only by injecting a time limit the server no longer sends.
- **Fix A ⭐ Recommended**: Keep them as a documented safety net, and fix their comments (see F3).
  - Strength: If the timing rule changes again (e.g. a long idle limit, F4), the carry-over and the SPA guard already work. Both are small and isolated.
  - Tradeoff: Some unreachable code stays, and the backend pass has no test.
  - Confidence: MED — depends on whether a tutorial timer is likely to return.
  - Blind spot: Whether the user wants a tutorial idle limit (F4).
- **Fix B**: Remove the `roundComplete` parameter, the pass branch and the non-end-turn branch, and simplify `endTurnIfTimeUp`.
  - Strength: Less code, and every remaining path is reachable and tested.
  - Tradeoff: Touches MatchService, TutorialScript, the SPA and their tests; reintroducing a timer means rewriting it.
  - Confidence: HIGH — the reachability analysis comes from the gate and deadline code.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A — kept as a documented safety net; comments reworded under F3

### F3 — Stale javadoc and comments about deadline-ended tutorial turns

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: MatchService.java `startTutorial` javadoc ("the turn limit starts now"); TutorialScript.java:34-35 (class javadoc), :296 (`settle`), `opponentRound` javadoc; match-table.ts `endTurnIfTimeUp` comment ("its deadline sweep ends the turn")
- **Detail**: These still describe the timed tutorial; the code now sets no deadline while the script runs. A future reader could "fix" the code to match the comments.
- **Fix**: Reword each one to say the scripted turns are untimed (TutorialScript.timed) and that the branches are a safety net.
- **Decision**: FIXED — MatchService.startTutorial, TutorialScript class/endTurn/settle/opponentRound javadoc, match-table.ts endTurnIfTimeUp comment

### F4 — A tutorial left idle stays IN_PROGRESS forever

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/game/MatchStore.java:134-136 (`isTimedTurn`), frontend/src/app/lobby/lobby.ts (`offerTutorial`)
- **Detail**: Untimed turns are never picked up by the sweeper, so an abandoned tutorial never ends. The lobby then shows Resume instead of the first-time prompt until the player starts something else. Memory is no worse than before (one current entry per player, replaced on the next start), and the player is never stuck: Exit, Resign, New match, the Tutorial entry and PvP all still work.
- **Fix**: Accept as intended and note it in the F1 addendum.
  - Strength: Matches the user's "the lesson can't be lost" decision, with no new mechanism.
  - Tradeoff: A stale tutorial stays resumable until it is replaced.
  - Confidence: HIGH — verified paths: requireNotInPvp, startPvp and start all replace or ignore it.
  - Blind spot: None significant.
- **Decision**: FIXED — accepted as intended and recorded in the plan addendum

### F5 — TutorialProgress is not a signal

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: frontend/src/app/tutorial/tutorial-progress.ts; frontend/src/app/lobby/lobby.ts (`offerTutorial`)
- **Detail**: `offerTutorial` is a `computed` over a plain localStorage read, so it won't recompute after `markDone()`. LanguageService, the pattern it mirrors, keeps its state in a signal. There is no visible bug today, because the dialog closes itself.
- **Fix**: Back `done` with a signal initialised from storage and set it in `markDone()`.
- **Decision**: FIXED — TutorialProgress.done is a signal; spec added for a computed following markDone

### F6 — Unused `coach` class on the board's talking head

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: frontend/src/app/match-table/match-table.html (~397)
- **Detail**: `<app-talking-head class="coach">`, but no stylesheet has a `.coach` rule.
- **Fix**: Remove the class.
- **Decision**: FIXED — class="coach" removed

### F7 — END_TURN text falls back to a literal 1

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: frontend/src/app/i18n/en.ts:78, frontend/src/app/i18n/pl.ts:91
- **Detail**: When `draw` or `budgetGrowth` is missing, the step text uses a hard-coded 1. That bends the rule that rule numbers come only from the server. The server always sends both params today.
- **Fix**: Drop the numeric fallback and leave out the clause when a param is missing.
- **Decision**: FIXED — END_TURN text drops a clause when its param is missing (en.ts, pl.ts)

### F8 — TUTORIAL_STEPS is kept in sync with the Java enum by hand

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: frontend/src/app/game/match.ts (`TUTORIAL_STEPS`), src/main/java/com/example/itcardbrawl/game/TutorialStep.java
- **Detail**: messages.spec.ts checks the i18n keys against `TUTORIAL_STEPS`, but nothing ties `TUTORIAL_STEPS` to `TutorialStep`. A new backend step would ship with no text, and the SPA would show no bubble.
- **Fix**: Add a backend test that reads `frontend/src/app/game/match.ts` and asserts `TUTORIAL_STEPS` equals `TutorialStep.values()`.
- **Decision**: FIXED — TutorialScriptTests.spaStepIdsEqualTheEnum reads frontend/src/app/game/match.ts
