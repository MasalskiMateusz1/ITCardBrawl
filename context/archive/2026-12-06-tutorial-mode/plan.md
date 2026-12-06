# Guided Tutorial Match Implementation Plan

## Overview

A guided first match for new players. A new `MatchMode.TUTORIAL` match starts from a staged position: the player has Developers, the computer has Testers. A server-side script walks the player through budget, playing a card, attacking (through a Guard), events (targeted and lasting several turns) and ending a turn, while the opponent plays scripted rounds that show ON_PLAY_DAMAGE, OVERTIME and TRAP. When the script ends, the same match continues against the normal `ComputerOpponent`. The server decides the step; the SPA shows a "talking head" (a portrait with a speech bubble) at the edge of the screen and highlights what it talks about. The lobby prompts first-timers once (Play / Skip). After that the tutorial stays in the lobby menu, and "done or skipped" lives in localStorage.

## Current State Analysis

The research (`context/changes/tutorial-mode/research.md`) maps the building blocks. Planning checked these gaps against the code:

- **Legality reaches the SPA as data.** `MatchViewRenderer.render` passes `engine.legalMoves(outcome.match(), outcome.viewer())` into `MatchView.of` (`api/MatchViewRenderer.java:32-36`). Every `HandCardView.playable/targets` and `BoardCharacterView.canAttack/attackTargets` is derived from that list (`api/MatchView.java:225-270`). Filtering the list by the tutorial step greys out everything else on the board without new SPA rules. `legalMoves` never contains `Move.EndTurn` (`game/MatchEngine.java:74-77`), so End turn needs its own flag.
- **One gate for player moves.** Every STOMP move goes through `MatchService.move` (`game/MatchService.java:187-239`). It checks staleness, handles `EndTurn` separately (`:220-223`), then calls `engine.apply` (`:225`). A tutorial gate fits right before both.
- **One seam for opponent turns.** `opponent.playTurnSteps` is called only from `start` (`:94`) and the private `endTurn` (`:379`). `timeOut` (`:355-366`) ends a turn through `endTurn`, so manual and timed-out turn ends share the seam. A helper that picks "scripted round" or "normal computer" covers every path, including `expire` and lazy expiry in `current`.
- **Per-match state lives on `MatchStore.Entry`** (`game/MatchStore.java:45-183`), a record with `with*` copiers, changed atomically by `store.update`. The deadline already lives there "so the engine and the simulation stay free of time", and tutorial progress belongs there for the same reason.
- **A staged position is a plain `Match`.** `MatchFactory.create(Faction, Faction)` (`game/MatchFactory.java:57-72`) builds `MatchSide` records directly (`:89-97`); `BoardCharacter`, `CardInstance` and `MatchSide` are public records that tests already assemble by hand.
- **The catalog has every keyword at a cheap cost** (`src/main/resources/game/factions.json`):
  - Developers: `dev-junior` RUSH (1), `dev-force-push` targeted 3 damage (2), `dev-friday-hotfix` +2 attack to your board for 2 turns (4), `dev-fullstack` 2/3 (2).
  - Testers: `tst-intern` ON_PLAY_DAMAGE 1 (1), `tst-manual` GUARD 2/5 (3), `tst-automation` OVERTIME 4/5 (5), `tst-flaky-test` TRAP (4).
  - Neutral, in both decks: `neu-rubber-duck` HEAL 2 (2), `neu-coffee` +2 budget (1).
- **Mode checks are safe for a third value.** `MatchService.inPvp` (`:140`) and `RematchService` (`:162`) compare against `PVP`, so a tutorial counts as "not PvP" in both, which is correct. `MatchView.of` at `:79` is the test overload that derives `COMPUTER`/`PVP` and stays as it is. In the SPA, `match-table.ts:296,302,1794`, `rematch.ts:84,106` and `play-friend.ts:187` also compare against `'PVP'`.
- **The result overlay already does what we want.** `rematch.ts:83-85` calls `startMatch(faction)` with a faction picker for every non-PvP mode. That is the decided "New match / Lobby" ending, with no change.
- **The SPA ends the turn itself at zero.** `updateCountdown` (`match-table.ts:1791-…`) cancels targeting and calls end turn when the player's countdown hits zero. In a tutorial step where End turn is blocked, the server would reject that move.
- **There is no talking-head or highlight component**, no lobby dialog, and only one localStorage key (`itcardbrawl.language`, `i18n/language.service.ts:9,31-48`). An untracked `frontend/src/app/match-table/board-overlay/dialog-test-helper.ts` stubs `showModal` for jsdom.

## Desired End State

- On a first lobby visit (no tutorial flag), a modal dialog shows the talking head offering the tutorial. "Play" starts it; "Skip" or Esc sets the flag. The lobby menu always has a "Tutorial" entry.
- `POST /api/matches/tutorial` starts a `TUTORIAL` match from the staged position (409 while the player is in a PvP match), and the SPA opens `/match` with it.
- On each player turn of the script:
  - the talking head explains the current step;
  - the board highlights its targets;
  - only the step's moves are playable;
  - End turn is enabled only on end-turn steps.

  The server rejects anything else.
- The opponent's scripted rounds play out as replays with move captions.
- A timed-out turn makes the scripted opponent pass and repeats the unfinished step.
- After the last scripted round, a farewell step says the game is now real. The match continues against the normal computer and ends with the usual result overlay.
- The flag is set when the farewell step appears, or on Skip, resign or exit during a tutorial.
- Verified by:
  - a backend walkthrough test that plays the whole script through `MatchService`;
  - controller and view tests;
  - SPA specs;
  - Playwright baselines for the lobby prompt, the lobby menu and a tutorial board step.

### Key Discoveries:

- Restrict moves by filtering `legalMoves` in the renderer and gating the same set in `MatchService.move`: one source of truth, no SPA rule code (`api/MatchViewRenderer.java:32-36`, `game/MatchService.java:220-225`).
- Every opponent turn goes through `endTurn` → `opponent.playTurnSteps` (`game/MatchService.java:373-387`), and timeouts take the same path (`:355-366`).
- `MatchEvent.MoveExplained(side, MoveReason, card, target, amount)` (`game/MatchEvent.java:62`) captions computer moves in the replay (`api/MatchView.java:134-145`). Scripted moves reuse it with a reason from `MoveReason` (`game/MoveReason.java`).
- Rule numbers never appear as literals in the SPA (`context/archive/2026-11-23-ui-remaining-screens/plan.md:507`). Step texts take numbers and card names as params.
- `match-table.css` is near the 4 kB component-style warning (`context/changes/pvp-stats/research.md:280`). The highlight style goes in global `styles.css`, and the talking head is its own component.

## What We're NOT Doing

- No backend storage of "tutorial done". localStorage only, per browser (research decision 5).
- No tutorial for PvP, and no tutorial results in pvp-stats (it records only `PVP`).
- No faction choice in the tutorial: Developers vs Testers, fixed.
- No difficulty change after the hand-over. The normal `ComputerOpponent` plays (the "no difficulty levels" decision stands).
- No change to the turn timer or abandonment: 45 s plus bonuses, 3 timeouts abandon, as decided.
- No anchored tooltips or coach marks pointing at controls. The talking head sits at the screen edge, and highlights mark the board elements.
- No separate tutorial route. `/match` shows the tutorial like any current match, and lobby "resume" resumes it.
- No change to the rules engine (`MatchEngine`) or to `factions.json`.

## Implementation Approach

The server owns the lesson. `TutorialScript` (a Spring bean in `game/`) defines the staged position, an ordered list of player steps grouped into rounds, and the opponent's scripted moves after each round. `TutorialProgress` on `Entry` records the current step and the completed rounds. `MatchService`:

- gates player moves by the step's allowed set;
- advances the step after an allowed move;
- picks the scripted round or the normal computer whenever the opponent is to move.

The renderer filters `legalMoves` by the same allowed set and adds a `TutorialView` (step id, highlights, `endTurnAllowed`, params) to `MatchView`. The SPA reads `MatchView.tutorial`:

- the match table renders `ui/talking-head` with the step's i18n text once the board is idle;
- it puts a global `.tutorial-highlight` class on the highlighted elements;
- it disables End turn when it isn't allowed.

The lobby owns the first-time dialog and the menu entry. A small `TutorialProgress` SPA service wraps the localStorage flag.

Steps are goal-based. A step lists the moves that meet its goal (e.g. "any ready character attacks the Guard"), and any one of them completes it. Allowed moves are always a subset of the engine's legal moves, so the gate never makes an illegal move legal.

## Critical Implementation Details

**The tutorial gate must not block the deadline.** `timeOut` ends the turn through `endTurn` without passing the move gate, and that's what keeps the 45 s limit and abandonment working. In the SPA, the auto end turn at zero (`updateCountdown`) must not send `match.end-turn` while `tutorial.endTurnAllowed` is false, or the server answers with an illegal-move error. Let the server's sweep end the turn and push the new state, as it already does for the other player's turn in PvP.

**Round and step bookkeeping is by progress, not turn number.** A timed-out round leaves the step unchanged and the scripted opponent plays a single passing end of turn (reason `END_NO_GAIN`). The script's opponent round N runs only after player round N is complete. Scripted opponent moves resolve card ids to instance ids at runtime. A move that is no longer legal is skipped, as a safety net; the walkthrough test proves the happy path never skips one. Player steps get the same guarantee: a step with no allowed move is skipped. With End turn blocked, an empty step would otherwise force three timeouts and an ABANDONED loss.

**Keep the hidden information hidden.** `TutorialView` highlights refer to the viewer's hand, both boards and fixed zones only, never to the opponent's hand or deck.

## Phase 1: Tutorial match on the server

### Overview

A `TUTORIAL` match can be started, stored, resumed and rendered. It begins from the staged position, carries `TutorialProgress`, and its view carries a `tutorial` field. The script content is a stub, so this phase only fixes the contracts.

### Changes Required:

#### 1. Match mode

**File**: `src/main/java/com/example/itcardbrawl/game/MatchMode.java`

**Intent**: Add the third mode so the store, outcome and view can tell a tutorial from a computer match.

**Contract**: `enum MatchMode { COMPUTER, PVP, TUTORIAL }`. Update the javadoc. `MatchService.inPvp` and `RematchService:162` keep their `== PVP` / `!= PVP` checks unchanged.

#### 2. Tutorial progress on the store entry

**File**: `src/main/java/com/example/itcardbrawl/game/MatchStore.java`, new `game/TutorialProgress.java`

**Intent**: Keep the script position next to the deadline so it changes atomically with the match.

**Contract**:
- `record TutorialProgress(int step, int completedRounds)`, with a wither per change and a `done()` sentinel or flag for "script over, farewell seen".
- New `Entry` component `TutorialProgress tutorial`: `null` for `COMPUTER`/`PVP` entries.
- Every existing `Entry` copier (`withMatch`, `nextTurn`, `withPendingReplay`, `withTimeouts`, `withVersion`, `withBonus`) carries it through. Add `withTutorial(TutorialProgress)`.
- New factory `Entry.tutorial(Match, Participant.Human, Instant)`: mode `TUTORIAL`, sides as in `Entry.computer`, starting progress.
- The canonical constructor requires a non-null `tutorial` exactly when the mode is `TUTORIAL`.

#### 3. Staged position

**File**: new `src/main/java/com/example/itcardbrawl/game/TutorialScript.java`

**Intent**: One bean owns the tutorial: the staged starting `Match` (this phase), and the steps and opponent rounds (phase 2). It validates at construction, so a bad card id stops startup, like the catalog does.

**Contract**:
- `Match start()` builds a fresh staged match with a new UUID. Player = `developers`, opponent = `testers`, player active, mid-game turn number (e.g. 7). The draft values follow; phase 2 tunes them with the walkthrough test:
  - Player: HP 26, budget 4/4. Hand: `dev-junior`, `dev-force-push`, `neu-coffee`, `neu-rubber-duck`, `dev-friday-hotfix`. Board: `dev-fullstack`, ready to attack.
  - Opponent: HP 24, budget 4/4. Board: `tst-manual` (GUARD) and `tst-automation` (OVERTIME), both ready. Hand: `tst-intern`, `tst-flaky-test`, plus fillers.
  - Decks: the top cards are fixed for the scripted draws (the player draws `dev-backend` by round 3); the rest of each faction deck (minus the cards already placed) is shuffled with the injected `RandomGenerator`. Each side's cards total at most `DECK_SIZE` per the faction's deck list.
  - Log: a single `TurnStarted(PLAYER, turn)`.
- Instance ids are unique across both sides.
- The constructor checks that every card id it uses exists in `CardCatalog` (and is in that faction's deck list). Otherwise it throws `IllegalStateException` with a Polish message.

#### 4. Start a tutorial

**File**: `src/main/java/com/example/itcardbrawl/game/MatchService.java`

**Intent**: Start a tutorial like a computer match: it replaces the player's current computer or tutorial match, PvP blocks it, and the player starts, so there is no replay.

**Contract**: `public synchronized MatchOutcome startTutorial(Participant.Human player)`:
- calls `requireNotInPvp`;
- creates `Entry.tutorial(script.start(), player, null)` and calls `nextTurn` with `deadline(...)`;
- saves the entry and publishes `RematchService.Started`.

`MatchService` gains a `TutorialScript` constructor dependency; update both constructors and every `new MatchService(...)` in the tests. `MatchOutcome` gains a `TutorialProgress tutorial` component (null outside tutorials), filled by `outcome(...)` and kept by `seenBy`.

#### 5. Endpoint

**File**: `src/main/java/com/example/itcardbrawl/api/MatchController.java`

**Intent**: The lobby starts a tutorial with one call, under `/api`.

**Contract**: `POST /api/matches/tutorial` (no body) → 201 `MatchView`; 409 with the existing `PvpMatchInProgressException` handling, as in `start` (`:69-85`).

#### 6. View field

**File**: `src/main/java/com/example/itcardbrawl/api/MatchView.java`, `api/MatchViewRenderer.java`, new `api/TutorialView.java`

**Intent**: The SPA learns the step and what to highlight, and the board's legality flags show only the step's moves.

**Contract**:
- `MatchView` gains a last component `TutorialView tutorial`: null for `COMPUTER`/`PVP` and once the script is done. Existing factory overloads pass null.
- `record TutorialView(String step, List<HighlightView> highlights, boolean endTurnAllowed, Map<String, Object> params)`:
  - `HighlightView(String kind, Integer instanceId)`, where `kind` is one of `HAND_CARD`, `CHARACTER`, `BUDGET`, `END_TURN`, `EVENTS`, `OPPONENT_HERO`;
  - `params` holds the numbers and card names a step's text needs, already in the request language.
- `MatchViewRenderer.render` asks `TutorialScript` for the step's allowed moves and passes `legalMoves ∩ allowed` to `MatchView.of`. Replay steps already get `List.of()`. It also builds the `TutorialView`.
- In this phase the stub script exposes one step whose allowed set is all legal moves and whose `endTurnAllowed` is true.

#### 7. SPA types and service

**File**: `frontend/src/app/game/match.ts`, `frontend/src/app/game/game.service.ts`

**Intent**: Mirror the new contract in TypeScript.

**Contract**:
- `MatchMode = 'COMPUTER' | 'PVP' | 'TUTORIAL'`.
- `MatchView.tutorial: TutorialView | null`, plus the `TutorialView` and `HighlightView` interfaces.
- `GameService.startTutorial(): Observable<MatchView>` → `POST /api/matches/tutorial`.
- Fixtures that build `MatchView` (specs, `e2e/fixtures`) get `tutorial: null`.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- `MatchControllerTests` (or a new `TutorialControllerTests`) cover `POST /api/matches/tutorial`: 201 with `mode: TUTORIAL`, a non-null `tutorial`, the player active and the staged board; 409 while in PvP; 401 without sign-in
- A `TutorialScriptTests` case checks the staged match: unique instance ids, per-side card totals within the faction deck list, a GUARD and an OVERTIME character on the opponent's board
- A test starting from a computer match checks that starting a tutorial replaces it, and that `GET /api/matches/current` then returns the tutorial
- `BackendRoutesTests` still pass (the new route is under `/api`)
- Frontend tests pass: `cd frontend && npx ng test --watch=false`, including a `game.service.spec.ts` case for `startTutorial` (`httpTesting.verify()` in `afterEach`)
- Production build passes: `cd frontend && npm run build`

#### Manual Verification:

- `curl`/browser: with a signed-in session, `POST /api/matches/tutorial` returns the staged board with `"mode":"TUTORIAL"`

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Scripted lesson

### Overview

The full script: goal-based player steps, the move gate including End turn, the opponent's scripted rounds with captions, timeout carry-over, and the farewell step and hand-over to `ComputerOpponent`. A walkthrough test proves the whole lesson.

### Changes Required:

#### 1. Script content

**File**: `src/main/java/com/example/itcardbrawl/game/TutorialScript.java`, new `game/TutorialStep.java`

**Intent**: Define the lesson as data: steps the player must complete in order, grouped into rounds, each followed by the opponent's scripted moves.

**Contract**:
- `enum TutorialStep`. Its ids are the contract with the SPA's i18n keys (lower camel case in TS).
- Each step has:
  - a goal predicate over `(Match, Move)` that picks its allowed moves from `legalMoves`;
  - `endTurnAllowed`;
  - highlight and param builders.
- A round ends with an end-turn step.
- Scripted opponent moves name cards by card id (and the target by card id or hero) with a `MoveReason` for the caption.

Draft lesson (the walkthrough test tunes the numbers; the coverage list below is fixed):

| Round | Player steps (goal) | Opponent's scripted moves |
| ----- | ------------------- | ------------------------- |
| 1 (budget 4) | `BUDGET_AND_RUSH`: play Junior (RUSH; the budget is highlighted) → `ATTACK_GUARD`: Full-stack attacks the Guard (2 damage; Full-stack survives) → `TARGETED_EVENT`: force-push the Guard (3 more, it falls) → `ATTACK_HERO`: Junior (RUSH, played this turn) attacks the now-unguarded hero → `END_TURN`: end the turn (draw and budget growth explained) | play Intern (ON_PLAY_DAMAGE 1 on the player's hero); Automation attacks the player's hero; end of turn (OVERTIME 1) |
| 2 (budget 5) | `OPPONENT_KEYWORDS`: explains ON_PLAY_DAMAGE and OVERTIME; play Coffee (budget +2) → `HEAL`: play Rubber duck (hero +2) → `LASTING_EVENT`: play Friday hotfix (+2 attack to your board for 2 turns; see the events zone) → `ATTACK_BOOSTED`: Full-stack and Junior attack the hero, completed when no own character can attack → `END_TURN` | Flaky test (TRAP) on Full-stack; Automation attacks Junior; Intern attacks the hero; end of turn (OVERTIME 1) |
| 3 (budget 6) | `TRAP`: explains the trapped Full-stack; the Rubber duck (ready now, boosted by the still-active hotfix) attacks the Intern → `OWN_GUARD`: play the drawn Backend Developer (GUARD) → `END_TURN` (the hotfix's countdown was shown) | none: the normal computer takes over |
| — | `FAREWELL` on the next player turn: "the game is real now"; no restrictions, `endTurnAllowed` true | normal `ComputerOpponent` |

On paper the draft ends round 3 with the player at about 20 HP and the opponent at about 16. Every scripted target is named. Every player step has a ready attacker, a playable card or a legal target when the script reaches it.

Keyword coverage, enforced by the walkthrough test:
- the player plays RUSH, HEAL, a targeted event, a lasting event and a budget gain, and attacks through a GUARD;
- the opponent shows ON_PLAY_DAMAGE, OVERTIME and TRAP;
- the player leaves the script with an HP lead.

#### 2. Move gate and step progression

**File**: `src/main/java/com/example/itcardbrawl/game/MatchService.java`

**Intent**: In a tutorial with the script running, accept only the step's allowed moves (End turn only when allowed), and advance the step after each accepted move.

**Contract**:
- In `move`, after the stale checks, if `current.tutorial()` is active:
  - reject a move outside the allowed set with `IllegalMoveException("Ten ruch nie jest teraz dostępny w samouczku")`;
  - after `engine.apply`, store `withTutorial(script.advance(progress, …))`.
- No dead ends: whenever the current step's allowed set is empty (the board drifted, e.g. after timeouts), the server skips it and moves on to the next step. When every remaining step of the round is empty, the end-turn step is current, so End turn is always reachable. The skipping runs wherever the progress is computed (after a move, after an opponent turn, at start), so the view never shows an empty step.
- `EndTurn` on an end-turn step completes the round (`completedRounds + 1`).
- `FAREWELL` puts no restrictions on moves. Ending the turn after it sets the progress to done, and the view then carries `tutorial: null`.
- `resign` is unaffected.

#### 3. Opponent seam and timeout carry-over

**File**: `src/main/java/com/example/itcardbrawl/game/MatchService.java`, `game/TutorialScript.java`

**Intent**: Every opponent turn in a running script is the scripted round. A turn ended by the deadline before the round is complete gets a passing opponent turn, and the same step continues on the next player turn.

**Contract**:
- A private `opponentTurn(Entry, Match) → List<Match>` replaces the direct `opponent.playTurnSteps` calls in `start` and `endTurn`.
- Outside a running script it delegates to `ComputerOpponent`.
- In a running script it returns `script.opponentRound(match, completedRounds, roundComplete)`:
  - each move is logged with `MoveExplained` before it is applied, like `ComputerOpponent.playTurnSteps`;
  - a move that is no longer legal is skipped;
  - the round always ends with `EndTurn`;
  - an incomplete round yields only the passing `EndTurn` (`END_NO_GAIN`).
- After the last scripted round, the normal opponent plays and the progress moves to `FAREWELL`.
- `timeOut` and the abandonment count stay as they are.

#### 4. Renderer uses the real steps

**File**: `src/main/java/com/example/itcardbrawl/api/MatchViewRenderer.java`, `api/TutorialView.java`

**Intent**: Replace the phase-1 stub with the script's allowed moves, highlights and params.

**Contract**:
- The filtered `legalMoves` equals the move gate's allowed set: same function, same inputs.
- Highlights for the opponent's side refer only to board characters and `OPPONENT_HERO`.
- Card names in `params` come from `card.name().in(language)`.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- `TutorialWalkthroughTests` drives `MatchService` with a fixed clock through every step, choosing the first allowed move from the rendered view. It asserts:
  - each step has at least one allowed move;
  - a disallowed play, attack and End turn are rejected;
  - the log contains RUSH, HEAL, targeted-event and lasting-event plays, a budget gain, an attack on the GUARD, and `AbilityTriggered` ON_PLAY_DAMAGE and OVERTIME from the opponent and a TRAP effect;
  - no scripted opponent move was skipped;
  - `FAREWELL` follows the last round, and the view's `tutorial` is null after it;
  - the player's HP is above the opponent's at the hand-over.
- A timeout test lets the deadline pass mid-round 1 via `expire`. It asserts the opponent only ends its turn, the same step is current again, and three timeouts in a row abandon the match (`ABANDONED`). It also builds a drifted board where the current step has no allowed move and asserts the step is skipped (End turn reachable, never an empty allowed set in the view).
- A view test checks that a tutorial view's `playable`/`canAttack` flags match the step's allowed moves, and that `tutorial` is null for `COMPUTER` and `PVP` views.
- A test checks that a non-tutorial computer match still uses `ComputerOpponent` (no regression in `MatchServiceTests`).

#### Manual Verification:

- Driving a tutorial through the STOMP flow (e.g. the existing manual board with phase 1's start call) shows only the step's cards playable, and the opponent's scripted replay captions read sensibly in PL and EN.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Lobby offer

### Overview

The talking-head component and portrait, the first-time prompt dialog, the always-present "Tutorial" menu entry, the localStorage flag, and the start flow into `/match`.

### Changes Required:

#### 1. Talking head

**File**: new `frontend/src/app/ui/talking-head/talking-head.{ts,html,css,spec.ts}`, new `frontend/src/assets-media/mentor.svg`, `frontend/src/styles.css`

**Intent**: One reusable presentational piece, used by the lobby dialog and the board: a mentor portrait plus a speech bubble with projected content (text and action buttons).

**Contract**:
- `<app-talking-head>`: inputs `heading?: string`, `placement: 'dialog' | 'board'`; content projection for the body and actions.
- The portrait is an original stylised SVG character (no likeness of existing characters), referenced via `url()` from `styles.css` as a `--mentor-portrait` token.
- New role-named tokens in `styles.css`: the bubble surface, border, tail size, portrait size and the highlight ring colour/width. No literal values in the component CSS.
- The bubble is announced politely (`role="status"` on the text container in the board placement).
- Reduced motion: the entrance animation is off under `prefers-reduced-motion`.

#### 2. Tutorial flag

**File**: new `frontend/src/app/tutorial/tutorial-progress.ts` (+ spec)

**Intent**: The single place that reads and writes "tutorial done or skipped".

**Contract**:
- `@Injectable({providedIn:'root'}) TutorialProgress { done(): boolean; markDone(): void }`.
- Key `itcardbrawl.tutorial`, value `'done'`.
- localStorage access wrapped in try/catch like `language.service.ts:31-48`. Unavailable storage counts as "not done", and `markDone` is a no-op then.

#### 3. Prompt dialog and menu entry

**File**: `frontend/src/app/lobby/lobby.{ts,html,css,spec.ts}`, new `frontend/src/app/lobby/tutorial-prompt/tutorial-prompt.{ts,html,css,spec.ts}`

**Intent**: First-timers get a modal prompt; everyone gets a menu entry.

**Contract**:
- `app-tutorial-prompt` wraps a native `<dialog>` opened with `showModal()` when `!progress.done()` and `!canResume()` on lobby init. A player with a match to resume (e.g. back from a tutorial via the browser's back button) gets Resume, not a prompt that would restart the lesson. Inside it, `app-talking-head` with "Play the tutorial" (`.btn btn-primary`) and "Skip" (`.btn btn-ghost`).
- Skip and Esc (the `cancel` event) call `markDone()`. Play doesn't: the board marks it at the farewell, resign or exit (phase 4), so a player who opens the tutorial and never reaches those is prompted again.
- The lobby nav gets a `<button class="btn btn-secondary btn-md">` "Tutorial" after "Play a friend" and before "Rules", so the first `<a>` stays "New match" for the existing spec.
- Both Play and the menu entry call `game.startTutorial()` → `setStartedMatch(view)` → navigate to `/match`.
- On 409, the lobby shows an `app-notice kind="warning"` with a new string ("Finish your match with a friend first"); on any other error, a danger notice.
- The SPA specs use `dialog-test-helper.ts` for `showModal` in jsdom.

#### 4. Strings

**File**: `frontend/src/app/i18n/messages.ts`, `pl.ts`, `en.ts`

**Intent**: Every new lobby/prompt string in both languages.

**Contract**: a `tutorial` group (prompt heading, prompt body, play, skip, menu entry, PvP-conflict notice, start-failed notice).

#### 5. Visual gate

**File**: `frontend/e2e/screens.spec.ts`, `frontend/e2e/mock-api.ts`, baselines under `frontend/e2e/__screenshots__/`

**Intent**: Pin the lobby with the prompt open and the lobby with the flag set (menu entry visible).

**Contract**:
- Two lobby states: storage empty (dialog open) and `itcardbrawl.tutorial = done`.
- Existing lobby baselines are regenerated because the menu gained an entry.
- Baselines come from `npm run e2e:linux`.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- `tutorial-progress.spec.ts`: done/markDone round trip; throwing storage is tolerated
- `tutorial-prompt.spec.ts` / `lobby.spec.ts`: the prompt opens only without the flag and without a match to resume; Skip and Esc set the flag, Play doesn't; Play and the menu entry call `POST /api/matches/tutorial` and navigate to `/match`; 409 shows the warning notice. Polish is asserted with `pl` stored first; `localStorage` is cleared and `httpTesting.verify()` called in `afterEach`.
- `talking-head` spec: renders the projected text and actions, and the `placement` class
- Production build passes, with no new component-style budget warning: `cd frontend && npm run build`
- Playwright screens suite passes against the regenerated Linux baselines: `cd frontend && npm run e2e:linux`

#### Manual Verification:

- First visit in a fresh browser profile: the prompt appears, focus is inside it, Esc closes it and it doesn't come back on reload
- The "Tutorial" entry starts the tutorial and lands on the staged board; the language switch changes the prompt text
- The portrait and bubble look consistent with the dark design system at the lobby's layout widths

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: Board coaching

### Overview

The match table shows the talking head with the step's text when the board is idle, highlights the step's elements, gates End turn, and marks the tutorial done at the right moments. Board baselines are added.

### Changes Required:

#### 1. Talking head on the table

**File**: `frontend/src/app/match-table/match-table.{ts,html}`, `match-table.spec.ts`

**Intent**: Show the current step only when the player can act, at the screen edge, never covering the hand or End turn.

**Contract**:
- A `tutorialStep` computed from `match().tutorial` is shown when `!busy()` and the match is in progress. During replays it is hidden.
- The text comes from `texts().tutorial.steps[step]`, a function of `params`.
- `FAREWELL` also has a "Got it" (`.btn btn-ghost`) that hides the bubble locally for this match id. The server drops the field after the next end of turn anyway.

#### 2. Highlights

**File**: `frontend/src/app/match-table/match-table.{ts,html}`, `frontend/src/app/match-table/status-panel/status-panel.{ts,html,spec.ts}`, `frontend/src/styles.css`

**Intent**: Mark the elements the step refers to with one global, token-driven class.

**Contract**:
- `.tutorial-highlight` in `styles.css`: an outline/glow from the new highlight tokens, with no animation under reduced motion.
- The table maps the `HighlightView`s onto the existing elements:
  - `HAND_CARD`/`CHARACTER` → a class binding on the elements that carry `data-instance-id`;
  - `END_TURN` → a class binding on `.end-turn`;
  - `EVENTS` → a class binding on the player's `app-zone-side` host;
  - `OPPONENT_HERO` → a class binding on the opponent's `app-status-panel` host;
  - `BUDGET` → a new `highlightBudget` input on `app-status-panel`, which puts the class on its own `.budget` (status-panel.html:22). Match-table's bindings can't reach into a child's template.
- Class bindings only, no DOM queries, so `match-table.css` gains no new rules.

#### 3. End-turn gating and the countdown

**File**: `frontend/src/app/match-table/match-table.ts`

**Intent**: Respect `endTurnAllowed`, including at countdown zero.

**Contract**:
- The End turn button is disabled when `tutorial && !tutorial.endTurnAllowed`.
- `updateCountdown`'s zero handler skips sending end turn in that case and leaves it to the server sweep (see Critical Implementation Details).
- Other modes are unchanged.

#### 4. Done flag

**File**: `frontend/src/app/match-table/match-table.ts`

**Intent**: Stop prompting once the player has been through or out of it.

**Contract**: `TutorialProgress.markDone()` when a view with `mode === 'TUTORIAL'` carries `tutorial.step === 'FAREWELL'`, when the player resigns a tutorial, or when they use Exit during one.

#### 5. Step strings

**File**: `frontend/src/app/i18n/messages.ts`, `pl.ts`, `en.ts`

**Intent**: The mentor's lines for every `TutorialStep`, in PL and EN, using params for card names and numbers.

**Contract**:
- `tutorial.steps: Record<TutorialStepId, (params) => string>`. The keys equal the backend enum.
- A spec asserts that every step id has a text in both languages.

#### 6. Visual gate

**File**: `frontend/e2e/match-board.spec.ts`, `frontend/e2e/fixtures/`, baselines

**Intent**: Pin a tutorial step on the board: talking head, highlighted hand card and budget, End turn disabled.

**Contract**:
- A `TUTORIAL` fixture at step `BUDGET_AND_RUSH`, plus one at `END_TURN` (End turn highlighted and enabled).
- Rendered with `mockMatch`; Linux baselines via `npm run e2e:linux`.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- `match-table.spec.ts` tutorial cases:
  - the bubble shows the step text when idle and hides during a replay;
  - highlights land on the right elements (the budget through the status-panel input);
  - End turn is disabled when not allowed, and countdown zero sends no end turn then;
  - the flag is set on `FAREWELL`, on resign and on Exit;
  - a `COMPUTER` match shows no bubble and behaves as before.
- The i18n spec: every `TutorialStep` id has PL and EN text
- Production build passes without new style-budget warnings: `cd frontend && npm run build`
- Playwright board suite passes against the new Linux baselines: `cd frontend && npm run e2e:linux`
- Backend still green: `./mvnw -B verify`

#### Manual Verification:

- Play the whole tutorial from the lobby prompt in PL, then in EN. Each bubble matches what is highlighted; nothing but the step's moves can be played; the opponent's rounds read well.
- Let one turn time out mid-step: the opponent passes, the same step returns, and the countdown and timeout notice behave as in a computer match
- After the farewell, the match plays to a result. The overlay offers a faction choice for a new match and the lobby, and the lobby no longer prompts.
- Keyboard-only and with reduced motion on: the bubble is readable, focus isn't stolen, and highlights don't animate

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding.

---

## Testing Strategy

### Unit Tests:

- `TutorialScriptTests`: staged match validity; startup validation rejects an unknown card id; each step's goal picks a non-empty subset of legal moves on the scripted path.
- `MatchService` tutorial cases: move gate (play, attack, End turn), step advance, round completion, the opponent seam choosing script vs computer, timeout carry-over, abandonment after 3.
- SPA: `TutorialProgress`, `talking-head`, `tutorial-prompt`, lobby entry, match-table tutorial rendering and gating, i18n completeness.

### Integration Tests:

- `TutorialWalkthroughTests`: the full lesson through `MatchService` and the renderer with a fixed clock, asserting keyword coverage and the hand-over.
- Controller: `POST /api/matches/tutorial` 201/409/401; current match after start.
- Playwright: lobby prompt and menu, tutorial board steps (Linux baselines).

### Manual Testing Steps:

1. Fresh browser profile → sign in → the prompt appears → Skip → reload: no prompt; the "Tutorial" entry is visible.
2. Start the tutorial from the menu; follow every step; check that only the highlighted moves are possible.
3. Restart the tutorial; idle through one turn; confirm the opponent passes and the step repeats.
4. Finish the script; play the match out; use the overlay's new-match choice.
5. Start a PvP match in another browser, then try the tutorial: the warning notice appears.

## Performance Considerations

None of note. The goal predicates run over `legalMoves` (tens of moves) once per move and once per render; the scripted rounds are a handful of moves.

## Migration Notes

None. The store is in memory, so existing matches disappear on deploy. `MatchView` only gains a nullable field, and the SPA ships in the same image.

## References

- Related research: `context/changes/tutorial-mode/research.md` (Decisions, 2026-12-06)
- Opponent loop to mirror for scripted rounds: `src/main/java/com/example/itcardbrawl/game/ComputerOpponent.java:70-85`
- Move flow and opponent seam: `src/main/java/com/example/itcardbrawl/game/MatchService.java:187-239,355-405`
- Legality into the view: `src/main/java/com/example/itcardbrawl/api/MatchViewRenderer.java:32-36`, `api/MatchView.java:220-270`
- Start hand-off: `frontend/src/app/game/game.service.ts:14-35`, `frontend/src/app/new-match/new-match.ts:89-111`
- localStorage pattern: `frontend/src/app/i18n/language.service.ts:31-48`
- Rule numbers from the server only: `context/archive/2026-11-23-ui-remaining-screens/plan.md:507`

## Addendum (2026-12-06): untimed scripted turns

Recorded after the implementation review (`reviews/impl-review.md`, F1/F2/F4). The phase blocks above are kept as planned; this addendum takes precedence where they disagree.

- **Decision (user, during Phase 4):** the scripted turns have no turn limit. With the timer, a player who let turns run out could lose the lesson: each timed-out turn gave the opponent a passing turn whose OVERTIME hit the player's hero, and 3 timeouts in a row abandoned the match. This replaces "No change to the turn timer or abandonment" (What We're NOT Doing) for the scripted part only.
- **How:** `TutorialScript.timed(progress)` is false while the script runs, except on `FAREWELL`. `MatchService.deadline` returns null then, and `MatchViewRenderer` sends `turn.timeLimitSeconds: null` (`MatchView.withoutTimeLimit`), so the SPA shows no countdown. From `FAREWELL` on, the usual 45 s limit, bonuses and abandonment apply.
- **Timeout carry-over (Phase 2 §3, Critical Implementation Details):** kept as a safety net, now unreachable. This covers the incomplete-round pass in `opponentRound`, the "other step" branch of `TutorialScript.endTurn` and the SPA's countdown-zero guard in `endTurnIfTimeUp`. They take effect again if a tutorial timer ever returns.
- **Tests:** the planned timeout tests (Progress 2.3) were replaced in dad37c7 by `scriptedTurnsHaveNoDeadlineSoTheLessonCannotBeLostByWaiting` and `turnLimitReturnsWithTheFarewell`. Manual check 4.8 was verified as "no countdown during the scripted rounds; waiting doesn't end the turn; the countdown appears at the farewell".
- **Idle tutorials:** an untimed tutorial left alone stays `IN_PROGRESS` until the player replaces it (New match, Tutorial, PvP) or resigns. Meanwhile the lobby offers Resume, not the first-time prompt. Accepted as intended.
- **Step key naming:** the SPA's i18n keys are the backend enum names (`BUDGET_AND_RUSH`, …), as Phase 4 §5 says; Phase 2 §1's "lower camel case" was not followed. `TutorialScriptTests.spaStepIdsEqualTheEnum` keeps `TUTORIAL_STEPS` in `frontend/src/app/game/match.ts` equal to `TutorialStep`.
- **Small additions beyond the plan:**
  - the bubble's heading with the round number (`coachHeading`, from a `round` param);
  - a pulsing glow on `.tutorial-highlight` (`--color-highlight-glow`), still under reduced motion;
  - an in-flight flag that disables the lobby's Tutorial entry;
  - `frontend/src/app/testing/dialog-test-helper.ts`, created new (the plan assumed it existed).

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Tutorial match on the server

#### Automated

- [x] 1.1 Backend tests pass: `./mvnw -B verify` — 89a488a
- [x] 1.2 Controller tests cover `POST /api/matches/tutorial` (201 staged TUTORIAL view, 409 in PvP, 401 signed out) — 89a488a
- [x] 1.3 `TutorialScriptTests` checks the staged match (unique ids, deck totals, GUARD and OVERTIME on the opponent board) — 89a488a
- [x] 1.4 Starting a tutorial replaces a computer match and becomes the current match — 89a488a
- [x] 1.5 `BackendRoutesTests` still pass — 89a488a
- [x] 1.6 Frontend tests pass, including `startTutorial` in `game.service.spec.ts` — 89a488a
- [x] 1.7 Production build passes: `npm run build` — 89a488a

#### Manual

- [x] 1.8 `POST /api/matches/tutorial` returns the staged board with mode TUTORIAL — 89a488a

### Phase 2: Scripted lesson

#### Automated

- [x] 2.1 Backend tests pass: `./mvnw -B verify` — db6dae4
- [x] 2.2 `TutorialWalkthroughTests` plays the whole script with keyword coverage, no skipped scripted move, FAREWELL then null, HP lead at the hand-over — db6dae4
- [x] 2.3 Timeout mid-round: the opponent passes, the step repeats, three timeouts abandon, an impossible step is skipped — db6dae4
- [x] 2.4 Tutorial view legality flags equal the step's allowed moves; `tutorial` is null for COMPUTER and PVP — db6dae4
- [x] 2.5 Non-tutorial computer matches still use `ComputerOpponent` — db6dae4

#### Manual

- [x] 2.6 Only the step's moves are playable over STOMP, and the scripted captions read well in PL and EN — db6dae4

### Phase 3: Lobby offer

#### Automated

- [x] 3.1 Frontend tests pass: `npx ng test --watch=false` — 6f00bf4
- [x] 3.2 `tutorial-progress.spec.ts` round trip and storage failure — 6f00bf4
- [x] 3.3 Prompt and lobby specs: prompt only without the flag or a resumable match, Skip/Esc set it, Play and menu start the tutorial, 409 notice — 6f00bf4
- [x] 3.4 `talking-head` spec — 6f00bf4
- [x] 3.5 Production build passes without a new style-budget warning — 6f00bf4
- [x] 3.6 Playwright screens suite passes on regenerated Linux baselines — 6f00bf4

#### Manual

- [x] 3.7 Fresh profile: the prompt appears with focus inside, Esc closes it, no prompt after reload — 6f00bf4
- [x] 3.8 The menu entry starts the tutorial; the language switch changes the prompt text — 6f00bf4
- [x] 3.9 Portrait and bubble fit the dark design system — 6f00bf4

### Phase 4: Board coaching

#### Automated

- [x] 4.1 Frontend tests pass: `npx ng test --watch=false` — dad37c7
- [x] 4.2 `match-table.spec.ts` tutorial cases (bubble when idle, highlights, End turn gating and countdown zero, done flag, COMPUTER unchanged) — dad37c7
- [x] 4.3 Every TutorialStep id has PL and EN text — dad37c7
- [x] 4.4 Production build passes without new style-budget warnings — dad37c7
- [x] 4.5 Playwright board suite passes on new Linux baselines — dad37c7
- [x] 4.6 Backend still green: `./mvnw -B verify` — dad37c7

#### Manual

- [x] 4.7 Full tutorial in PL and EN: bubbles match the highlights; only the step's moves are possible — dad37c7
- [x] 4.8 A timed-out turn mid-step: the opponent passes, the step returns, the countdown behaves as usual — dad37c7
- [x] 4.9 After the farewell, the match plays to a result; the overlay offers a new match and the lobby; no prompt afterwards — dad37c7
- [x] 4.10 Keyboard-only and reduced motion: readable bubble, no stolen focus, no animated highlights — dad37c7
