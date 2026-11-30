# Event-card visuals (plays you can see) Implementation Plan

## Overview

Make every play on the board readable, for both the player and the computer:
- Every played card is revealed face-up at the board centre.
- Event effects fly to their targets: a red-orange **bolt** for damage, a violet **orb** that bursts into a chain ring for a trap, and a green **beam** with sparkles for a heal. Area effects **sweep** the affected boards.
- Attacks animate the same way for both sides.
- The computer's draws fly from its deck into a face-down hand at the top edge of the board.
- Budget gains get a cue.
- A trapped character carries a chain marker until the trap expires, and then breaks free.

To make room for the animations, computer replay steps wait for their animations, and each card the player plays adds 7 s to their turn (turn capped at 90 s).

The server describes what happened. The SPA only renders it.

## Current State Analysis

Full findings: `context/changes/event-card-visuals/research.md`, sections 1–6 and the follow-up.

- **The server knows what happened but does not send it.** `MatchEvent.EffectApplied` and `Attacked` are logged (`src/main/java/com/example/itcardbrawl/game/MatchEvent.java:25-38`) but reach the client only as log text (`api/MatchLogFormatter.java:33-70`). `lastEvent` has no target (`api/MatchView.java:267-276`). `ReplayStepView` has no action descriptor (`api/MatchView.java:58-66`).
- **The domain does not log damage or healing to characters**:
  - `addCharacterDamage`/`healCharacter` (`game/MatchEngine.java:163-235`) emit nothing.
  - For area scopes, `EffectApplied.targetCharacter` is null.
  - Budget changes are not logged at all: turn-start growth (`MatchEngine.java:447-448`) and the clamp on BUDGET_GAIN/BUDGET_MAX (`:139-146`).
  - Diffing states is not an option, because damage clears at every end of turn (`MatchEngine.java:409-410`).
- **Hidden info**: `CardDrawn.card` for the OPPONENT side would leak the computer's hand. The rule that the hand never leaves the server is at `api/MatchView.java:29-32` and is pinned by `MatchControllerTests.viewDoesNotRevealOpponentHandOrDraws` (:804).
- **Turn time**:
  - The deadline is set once, when the turn starts: `now + TURN_LIMIT(45 s) + replaySteps × REPLAY_STEP(700 ms) + GRACE(3 s)` (`game/MatchService.java:153-161`).
  - Moves within the turn keep it (`:107`, `MatchStore.java:42-44`).
  - The SPA counts down from `turn.timeLimitSeconds` and never re-syncs within a turn (`frontend/src/app/match-table/match-table.ts:1464-1484`).
  - The replay plays steps `REPLAY_STEP_MS` (700) apart (`match-table.ts:66-70, 1364-1404`). The last step is never rendered; `finishReplay` shows the final view instead.
- **The SPA's FX are attack-only and live inside the 1650-line table component**:
  - The player's own attack is driven by a before-snapshot plus an HP diff (`match-table.ts:627-715`).
  - `FxDirective`, `DamageFloats` and `prefersReducedMotion` are in `match-table/attack-fx/attack-fx.ts`.
  - The aim-arrow arc maths is in `match-table/aim-arrow/aim-arrow.ts:6-48`.
  - No FX run during a replay. The prod-ui follow-up F7 asks to move the FX out of the table (`context/archive/2026-11-22-prod-ui/follow-ups/review-fixes.md:14-16`).
- **The opponent's hand** is a row of card backs in the left aside (`match-table/side-cards/*`, `match-table.html:353-357`). They pop in, but nothing flies from the deck.

## Desired End State

- `MatchView` and every `ReplayStepView` carry two new fields:
  - `actions`: an ordered list describing what that move did.
  - `fxMs`: how long the SPA shows it.
- The server's deadline allows exactly the replay's total `fxMs`. Each card the player plays adds 7 s, up to a 90 s playable turn, and `turn.bonusSeconds` reports the bonus.
- On the table, every card play shows the face-up card at the board centre for about 0.8 s, then its effect:

  | Effect | Animation |
  |---|---|
  | Single-target damage | Bolt |
  | Trap | Orb, then a chain ring, then a lasting chain marker |
  | Heal | Beam, then sparkles, then a green `+N` |
  | Area damage or heal | Sweep over the affected board(s) |
  | Hero damage | Bolt to the hero panel |
  | On-play / overtime abilities | Bolt or beam from the character |
  | Attacks (both sides) | Lunge, hit flash and `−N` |
  | Computer draws | Fly from its deck into the top-edge face-down hand |
  | Budget gains | Glow on the budget, then `+N` |
  | Trap expiry | Break-free cue |

- A computer step waits for its animations. During the player's own animations the controls are blocked, and the countdown shows the added seconds.
- Under `prefers-reduced-motion`, nothing travels. The reveal and the numbers show in place, and the timing is unchanged.
- **Verify**:
  - `./mvnw -B verify`, `cd frontend && npx ng test --watch=false` and `npm run build` are green.
  - `npm run e2e:linux` is green against regenerated baselines.
  - The manual pass in Phase 6.

### Key Discoveries:

- **Replay logs grow by prefix.** Step i's log = step i−1's log + `[MoveExplained, …move events]` (`game/ComputerOpponent.java:70-85`, `Match.withEventAt`). Each step's fragment is `step.log().subList(previous.log().size(), …)`.
- **Step 0 needs its "before" passed in.** `MatchView.of` calls `ReplayStepView.of(..., i == 0 ? null : …)` (`api/MatchView.java:47-49`), so the pre-end-turn log size must come from `MatchService.endPlayerTurn` (`:137-145`). `MatchStore.Entry.pendingReplay` (`:29`) must also keep it for the replay after a timed-out move.
- **The player's draw lands in the last replay step.** That step is never rendered; the final view's existing draw fly-in (`match-table.ts:1410-1448`) covers it.
- **Character abilities have no target field.** `AbilityTriggered` has none: ON_PLAY_DAMAGE always hits the enemy hero and HEAL the own hero (`MatchEngine.java:336-341`). The following `HpChanged` carries the amounts.
- **Two places assert exact fields.** `containsOnlyKeys` in `MatchControllerTests.startAlwaysHandsTurnToPlayer` (:294) and `endTurnReturnsReplayStepsWithGrowingLogSize` (:819-850) pin field sets, so new fields need those tests updated.
- **Three places hard-code the 700 ms step.** The e2e `opponent-replay` test hard-codes `REPLAY_STEP_MS = 700` (`frontend/e2e/match-board.spec.ts:22, 230`). The unit spec's `STEP_MS` (`match-table.spec.ts:23, 277`) and the `opponentReplay` fixture (`frontend/e2e/fixtures/board-states.ts`) also depend on it.

## What We're NOT Doing

- No new log lines. The two new domain events are FX-only and hidden from the battle log. Log texts and the 100-entry cap are unchanged.
- No skip or speed-up of the computer's replay; the earlier decision stands. No pausing of the player's countdown during the player's own animations: the 7 s bonus covers them.
- No time bonus for attacks or ending the turn. The bonus is for card plays only (characters and events).
- No visuals for burned cards, for event expiry other than traps, or for modifier-only events (ATTACK/HEALTH/GUARD/RUSH). Those get the card reveal only.
- No screen-reader announcements of plays. FX overlays stay `aria-hidden`, and the battle log remains the accessible record.
- No FX screenshot baselines. WAAPI animations do not follow Playwright's fake clock. FX are covered by unit specs and the manual pass, and the static board baselines are regenerated.
- No change to `lastEvent` (kept, still unused) and no new npm or Maven dependency.
- No full F7 refactor of `match-table.ts`. Only the FX move out, into `match-table/fx/`. Gestures stay.

## Implementation Approach

The server projects each move's log fragment into typed `actions`, attaching the per-target outcomes from two new FX-only domain events. It prices each action from one timing table (`FxTimings`) and sums the costs into `fxMs`. Those same durations drive the deadline allowance.

The SPA gains a table-scoped `FxPlayer`. Given `before view → actions → after view`, it resolves screen rects and plays the actions in sequence, each in the slot of its server-sent `durationMs`. It renders through one fixed, click-through `app-fx-layer` overlay plus the existing `[appFx]` cues and `DamageFloats`.

The existing attack animation is re-based onto `ATTACK` actions, so the player's and the computer's attacks share one path.

The opponent's hand moves into a new top row above the opponent's zone.

## Critical Implementation Details

- **Silent events vs the log contract.**
  - `CharacterHealthChanged` and `BudgetChanged` live in the domain log but must not become `LogEntryView`s.
  - `logSize` (`ReplayStepView`) and `LOG_LIMIT` must count **visible** entries only. Otherwise `final.log.slice(0, logSize)` in the SPA (`match-table.ts:1551`) cuts the wrong line.
  - Add one predicate (for example `MatchEvent.visibleInLog(event)`) and use it in `MatchView.of`, in `ReplayStepView.of` and in the formatter's guard.
  - Existing log and `logSize` tests must stay green unchanged. That is the proof.
- **The order of a step's state and its FX.** For a replay step, the SPA keeps showing the *previous* state while the step's pre-impact actions play: the reveal travels and the projectile flies. It applies the step's state at impact, so damage numbers, deaths (`animate.leave`) and the new board card appear when the projectile lands. For the player's own play, the request already removed the card from the hand. The reveal flies from the hand-slot rect captured before the request, the same pattern as `AttackSnapshot` (`match-table.ts:627-646`).
- **Deadline vs playback.** The server's allowance must equal the SPA's wait: the sum of each step's `fxMs` from the same `FxTimings`. The SPA must not add its own padding. The countdown still starts after `finishReplay`.

## Phase 1: Server — action list

### Overview

Every response and every replay step gets an ordered `actions` list built from the move's log fragment. It never reveals the computer's drawn cards.

### Changes Required:

#### 1. FX-only domain events

**File**: `src/main/java/com/example/itcardbrawl/game/MatchEvent.java`, `game/MatchEngine.java`

**Intent**: Record what the effects did to characters and budgets, so the view can report per-target outcomes, including those of area scopes.

**Contract**:
- `record CharacterHealthChanged(Side side, Side owner, CardInstance card, int delta)`. The `delta` is negative for damage and positive for a heal. It is the change actually applied: 0 when an undamaged character is healed, and the full damage even when the character dies.
- It is emitted from `addCharacterDamage` and `healCharacter`, right after the change.
- `record BudgetChanged(Side side, Side affected, int current, int max)` holds the values after the change. It is emitted for turn-start growth and for BUDGET_GAIN/BUDGET_MAX after the clamp.
- Both are excluded from the battle log by `MatchEvent.visibleInLog` (see Critical Implementation Details).

#### 2. Log view counts visible entries only

**File**: `api/MatchView.java`, `api/MatchLogFormatter.java`

**Intent**: Keep log texts, the 100-entry cap and `logSize` unchanged by the new silent events.

**Contract**:
- `log` is built from visible events only, and `LOG_LIMIT` applies to visible ones.
- `ReplayStepView.logSize` is the number of visible entries in that step's log, minus the dropped visible ones.
- The formatter's exhaustive `switch` handles the two silent types as unreachable (they are never passed).

#### 3. Action projection

**File**: new `api/ActionView.java` (sealed interface + records), used in `api/MatchView.java`

**Intent**: Describe the move as a typed, ordered list that the SPA can animate without diffing.

**Contract**: The JSON discriminator is `type`. The records, in log order:

| Type | Fields | Source |
|---|---|---|
| `PLAY` | `side, instanceId, card: CardFaceView` | `CardPlayed` |
| `EFFECT` | `side, sourceInstanceId, kind, scope, amount, targets: [Hit]` | `EffectApplied` + the following `CharacterHealthChanged` / `HpChanged` up to the next EffectApplied/AbilityTriggered |
| `ABILITY` | `side, sourceInstanceId, keyword, targets: [Hit]` | `AbilityTriggered` (ON_PLAY_DAMAGE, HEAL, OVERTIME) + the following `HpChanged` |
| `ATTACK` | `side, attackerId, targetId (null = hero), damageDealt, damageTaken` | `Attacked` |
| `DRAW` | `side, instanceId (null for OPPONENT)` | `CardDrawn` |
| `DEFEATED` | `side (owner), instanceId` | `CharacterDefeated` |
| `BUDGET` | `side (affected), current, max` | `BudgetChanged` |
| `EXPIRED` | `side, instanceId, targetId, trap: boolean` | `EventExpired` (+ the ActiveEvent's target) |

- `Hit` is `{instanceId: Integer|null, side: Side, delta: int}`, where `side` is the owner of the character, or the hero's side.
- A TRAP `EFFECT` has one Hit with `delta 0` on `targetCharacter`.
- `CardFaceView` is the face data `ui/card` needs: `cardId, faction, type, name, cost, attack, health, text, effects[text], duration`, localized like `HandCardView`.
- `MoveExplained`, `TurnStarted/Ended`, `MatchEnded` and `CardBurned` produce no action.
- Each `ActionView` also carries `durationMs`, which Phase 2 fills (0 in Phase 1).

#### 4. Fragments per response and per step

**File**: `api/MatchView.java`, `game/MatchService.java`, `game/MatchOutcome.java`, `game/MatchStore.java`, `api/MatchController.java`

**Intent**: Build each list from exactly the events that move produced.

**Contract**:
- `MatchView.actions` is the fragment of the player's `play`/`attack` move. It is empty for `current`, `start` and `end-turn`; their content is in the replay.
- `ReplayStepView.actions` is the fragment since the previous step.
  - For step 0 it starts at the pre-end-turn log size, which `MatchOutcome` gains as `replayBaseLogSize`. `MatchStore.Entry.pendingReplay` keeps it too.
  - For `start()` with the computer first, step 0 is the factory match with base 0.
- `MatchService.move` passes the pre-move log size for in-turn moves.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- `MatchViewTests` covers one action of every type, including an area DAMAGE with one Hit per character (including a kill), a TRAP Hit with delta 0, a heal on a full-HP target with delta 0, and an ON_PLAY_DAMAGE ability hitting the enemy hero
- `MatchControllerTests.viewDoesNotRevealOpponentHandOrDraws` is extended: no OPPONENT `DRAW` action carries an `instanceId` or card, in replay steps and after an opponent DRAW event
- The existing log text, `logSize` and `LOG_LIMIT` tests stay green without edits to their expectations
- Field-set assertions (`startAlwaysHandsTurnToPlayer`, `endTurnReturnsReplayStepsWithGrowingLogSize`) are updated for `actions`

#### Manual Verification:

- `GET /api/matches/current` and an end-turn response in the browser's network tab show readable `actions` for a computer turn that played an event and attacked

**Implementation Note**: After this phase's automated checks pass, pause for the human's manual confirmation.

---

## Phase 2: Server — timing, replay allowance and card-play bonus

### Overview

The server decides how long each action and step is shown. It allows exactly that much time for the replay, and it extends the player's turn by 7 s for every card played, up to a 90 s playable turn.

### Changes Required:

#### 1. Timing table

**File**: new `game/FxTimings.java` (or constants in `MatchRules`), `api/ActionView.java`

**Intent**: One source for animation durations, shared by the view (`durationMs`, `fxMs`) and the deadline.

**Contract**: These starting values are tuned in Phase 6. The SPA choreographs inside them.

| Action | durationMs |
|---|---|
| `PLAY` (reveal) | 1150 |
| `EFFECT` damage TARGET / PLAYER_DAMAGE | 750 |
| `EFFECT` TRAP | 850 |
| `EFFECT` heal TARGET | 1000 |
| `EFFECT` DAMAGE/HEAL area scopes | 700 |
| Other `EFFECT` kinds | 0 |
| `ABILITY` | 750 |
| `ATTACK` | 900 |
| `DRAW` OPPONENT | 600 |
| `DRAW` PLAYER | 0 |
| `BUDGET` with `current` up | 500 |
| `BUDGET` otherwise | 0 |
| `EXPIRED` trap | 500 |
| `EXPIRED` otherwise | 0 |
| `DEFEATED` | 0 |

- `fxMs` of a response is the sum of its actions.
- `fxMs` of a replay step is `max(REPLAY_STEP, sum)`, so a step with no FX keeps today's 700 ms pace. `MatchRules.REPLAY_STEP` stays the minimum.

#### 2. Deadline allowance and card-play bonus

**File**: `game/MatchService.java`, `game/MatchStore.java`, `game/MatchRules.java`, `game/MatchOutcome.java`

**Intent**: Use the real playback length, and add playing time for every card played.

**Contract**:
- Turn start: `deadline = now + Σ step fxMs (replay steps shown before the player's turn, the last step excluded, because it is never shown) + TURN_LIMIT + TURN_GRACE`.
- Constants: `CARD_PLAY_BONUS = 7 s` and `TURN_CAP = 90 s` (the playable turn, without replay and grace).
- `Entry` gains `int bonusSeconds`.
- On an accepted `Move.Play` by the player: `add = min(CARD_PLAY_BONUS, TURN_CAP − TURN_LIMIT − bonusSeconds)` (at most 45 s in total). The deadline grows by `add`, and so does `bonusSeconds`.
- A new turn resets `bonusSeconds` to 0.
- `MatchOutcome` carries `bonusSeconds`.

#### 3. Turn view

**File**: `api/MatchView.java`

**Intent**: Let the SPA extend its countdown without relying on its own clock.

**Contract**:
- `TurnView(number, active, timeLimitSeconds, bonusSeconds)`. `bonusSeconds` is the bonus granted so far this turn on the player's turn, otherwise 0.
- `MatchView.fxMs` and `ReplayStepView.fxMs` are added (int).

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- `MatchServiceTests`:
  - `deadlineAccountsForReplaySteps` and `currentAfterDeadlineEndsThePlayerTurnWithComputerTurn` now assert `Σ fxMs + TURN_LIMIT + GRACE`
  - New tests cover: a card play adds 7 s to the deadline and to `bonusSeconds`; attack and end turn add nothing; the bonus stops at 45 s total (7 plays → 42, 8th → +3, 9th → +0); a new turn resets it
- `MatchViewTests` checks `durationMs` for each row of the timing table and the step `fxMs = max(700, Σ)`
- The `MatchControllerTests` turn assertions include `bonusSeconds` (0 at the turn start, 7 after one play)

**Implementation Note**: After this phase's automated checks pass, pause for the human's manual confirmation.

---

## Phase 3: SPA — FX layer, attacks for both sides, waiting replay, countdown bonus

### Overview

Add the action types and a table-scoped FX engine, rebuild the attack animation on `ATTACK` actions (now also for the computer), let the replay wait `fxMs` per step, and grow the countdown by the bonus.

### Changes Required:

#### 1. Model types

**File**: `frontend/src/app/game/match.ts`

**Intent**: Mirror the new API fields.

**Contract**:
- An `Action` discriminated union on `type`, with the Phase 1 records plus `durationMs`. Also `Hit` and `CardFace`.
- `MatchView.actions`/`fxMs`, `ReplayStep.actions`/`fxMs`, and `TurnView.bonusSeconds`.

#### 2. FX engine and overlay

**File**: new `frontend/src/app/match-table/fx/` containing:
- `fx-player.ts`, an injectable provided by `MatchTable`
- `fx-layer.ts/.html/.css/.spec.ts`, the overlay
- `geometry.ts`, the arc maths extracted from `aim-arrow.ts:6-48`; `aim-arrow` imports it

Move `attack-fx/attack-fx.ts` into `fx/` (the `FxDirective`, `DamageFloats`, `prefersReducedMotion` and `leaveBoard` exports are kept).

**Intent**: Give the table one owner for every animation: sequencing, rects, cancellation and reduced motion. This also does the FX half of the prod-ui F7 follow-up.

**Contract**:
- `FxPlayer.play(actions, { before, apply, done })` runs the actions back-to-back, each in a `durationMs` slot.
  - It calls `apply()` (show the next state) at the first impact, or at the start if no action has an impact.
  - It calls `done()` after `Σ durationMs`. `cancel()` stops everything.
  - It exposes signals: `cues` (the `FxCue` map keyed `SIDE:id|panel`, as today), `floats` (`DamageFloat` with a new `variant: 'damage' | 'heal' | 'budget'`), `overlay` (what `app-fx-layer` draws), and `impactMs`, the leave delay for `animate.leave`, replacing the fixed `IMPACT_MS`.
- Rects come from `getBoundingClientRect` on `[data-instance-id]` / status panels, extracted from `fxElement` (`match-table.ts:648-656`). Screen-to-board px conversion uses `uiScale`.
- `app-fx-layer` is `position: fixed; inset: 0; pointer-events: none; aria-hidden`. It sits above the aim arrow and below the floats, so the layers are renumbered: arrow 15, fx-layer 16, floats 17, drag ghost 20.
- Reduced motion: nothing travels; cues and floats show in place; timing is unchanged.

#### 3. Attacks on actions, for both sides

**File**: `frontend/src/app/match-table/match-table.ts`, `.html`

**Intent**: Replace the before-snapshot plus HP-diff logic of the player's attack with `ATTACK` actions, so the computer's attacks animate identically.

**Contract**:
- `attack()` still captures the attacker and target rects before the request (the attacker may die).
- The response's `actions` drive the lunge, the hit and the `−damageDealt`/`−damageTaken` floats.
- `playAttack`'s HP diffing and its `replay.length > 1` bail-out are removed.

#### 4. Replay waits, and controls block during own FX

**File**: `frontend/src/app/match-table/match-table.ts`

**Intent**: Each step is shown for its server-sent `fxMs`, with its actions played over it. The player's own play blocks input while its FX run.

**Contract**:
- `playStep(i)` uses `FxPlayer.play(steps[i].actions, {before: current view, apply: () => setMatch(stepView(final, steps[i]))})`, then schedules the next step after `steps[i].fxMs`. This replaces `replayStepMs`.
- The `REPLAY_STEP_MS` token is removed, and specs use fake timers with fixture `fxMs`.
- `busy()` also includes `fxPlaying()`.
- `show()` cancels the FX as today.
- A non-replay response with `actions` plays them with `apply` = `setMatch(view)`.

#### 5. Countdown bonus

**File**: `frontend/src/app/match-table/match-table.ts`, `turn-timer/*`

**Intent**: Show the added seconds immediately.

**Contract**:
- `updateCountdown` remembers the last `bonusSeconds` for the countdown turn. On a response for the same turn it adds the difference to `secondsLeft`.
- The timer's `limit` becomes `timeLimitSeconds + bonusSeconds`, so the bar never exceeds 100%.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- `fx-player.spec.ts`:
  - sequencing by `durationMs`
  - `apply` at the first impact
  - `done` after the sum
  - `cancel` stops timers and cues
  - reduced motion: no `animate` calls, but floats and timing are kept
- The `match-table.spec.ts` attack-animation block is rewritten to `ATTACK` actions and passes for a player attack and for a computer attack inside a replay step
- The playback specs assert that step 2 starts after step 1's `fxMs` (for example 2000), not 700
- The countdown spec: a play response with `bonusSeconds` 7 raises `secondsLeft` by 7, and the bar limit is 52

#### Manual Verification:

- A computer attack during its turn lunges and shows damage, just like the player's own attack

**Implementation Note**: After this phase's automated checks pass, pause for the human's manual confirmation.

---

## Phase 4: SPA — card reveal, projectiles, heal, sweep, abilities, trap marker

### Overview

The visual vocabulary: every card is revealed, effects travel from the revealed card, and traps stay visible.

### Changes Required:

#### 1. Colour tokens

**File**: `frontend/src/styles.css`

**Intent**: Heal and trap colours as tokens (AGENTS.md: no hex in component CSS).

**Contract**: `--color-heal`, `--color-on-heal`, `--color-trap` and `--color-on-trap`, in the same block as `--color-danger` (:24-26). Green and violet, with contrast checked against the board background.

#### 2. Card reveal

**File**: `frontend/src/app/match-table/fx/` (reveal in `fx-layer`), `match-table.ts`

**Intent**: Make every play impossible to miss. Every card, both sides.

**Contract**:
- A `PLAY` action renders `ui/card` (full variant) from `CardFace`.
- It travels from its origin to the board centre, the turn-bar centre where the lifted card sits, in about 350 ms, holds for about 800 ms, and then hands off.
  - The origin is the captured hand-slot rect for the player, or the top-edge opponent hand for the computer (the left aside until Phase 5).
  - The hand-off goes to the projectile of the following `EFFECT`/`ABILITY`, or else to the new board character (a character play) or the active-events pile (a durational event).
- Under reduced motion it shows at the centre without travel.

#### 3. Effect visuals

**File**: `frontend/src/app/match-table/fx/*`

**Intent**: Distinct shape and colour per effect class, starting at the revealed card.

**Contract**:

| Effect | Path | Look | On impact |
|---|---|---|---|
| Damage TARGET, PLAYER_DAMAGE (hero panel) | Arc from `geometry.ts` | Glowing bolt with a trail, `--color-danger` | Hit flash (`[appFx]` `hit`) and a `−N` float per Hit |
| TRAP | Arc | `--color-trap` orb | Bursts into a chain ring around the target |
| Heal TARGET | Straight beam (SVG line) | `--color-heal` | Sparkles rise, green glow cue (new `FxCue` role `heal`) and a `+N` heal float. A delta of 0 shows no float |
| Area scopes (DAMAGE or HEAL) | A band sweeps across each affected zone: ENEMY_BOARD → the enemy zone; ALL_BOARDS → both; ENEMY_ALL → the enemy zone and the enemy hero; OWN_* → the own side | Bolt or heal colour | Per-Hit hit or heal cue and float as the band passes |
| `ABILITY` | Same as above, starting from the source character | ON_PLAY_DAMAGE/OVERTIME = bolt to the hero; HEAL = beam to the own hero | As above |

Modifier-only effects get the reveal only.

#### 4. Lasting trap marker and break-free

**File**: `frontend/src/app/match-table/board-slot/*` (or wherever board `<li>` content lives), `fx/*`

**Intent**: A trapped character visibly stays trapped until the trap expires.

**Contract**:
- `trapped === true` renders a static chain overlay on the board slot. It is state, not FX, so it also shows after a reload.
- An `EXPIRED` action with `trap: true` plays a short shatter cue on `targetId` before the state is applied.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- `fx-layer.spec.ts`: a `PLAY` renders an `app-card` with the face data; a damage `EFFECT` renders a bolt element targeting the Hit's rect; TRAP renders an orb; heal renders a beam; an area scope renders one sweep per affected zone; a heal with delta 0 renders no float
- `match-table.spec.ts`: a trapped board character renders the chain marker; an `EXPIRED` trap action sets a break-free cue; the reveal is shown for the player's own non-targeted play and for a computer play in a replay step
- No hex literals in the new component CSS (`grep -E '#[0-9a-fA-F]{3,6}' frontend/src/app/match-table/fx/*.css` finds nothing)

#### Manual Verification:

- Force push (damage), Flaky test (trap), Works on my machine (heal), Meeting (sweep over both boards) and Deadline (hero bolt) each look distinct and are easy to follow, for both sides
- A trap's chain marker stays until it expires, then breaks free
- The look under reduced motion (OS setting) is acceptable

**Implementation Note**: After this phase's automated checks pass, pause for the human's manual confirmation.

---

## Phase 5: SPA — opponent hand at the top edge, opponent draws, budget cue

### Overview

The computer's hand sits along the top edge of the board, its draws fly into it, and budget gains get a cue for both sides.

### Changes Required:

#### 1. Opponent hand row

**File**: `frontend/src/app/match-table/match-table.html`, `.css`, `side-cards/*`

**Intent**: A Hearthstone-style face-down hand above the opponent's board, mirroring the player's hand.

**Contract**:
- `.main` gets a new first row for `.opponent-hand`, which uses the player hand's overlap formula (`match-table.css:223-246`) with `app-card-back`s.
- `side-cards` for the opponent keeps only the deck pile. Its `handCount` input and the left-aside backs are removed.
- The zone heights are rebalanced so the board still fits 1280×720 at `--card-zoom` 0.7.
- `board-skeleton` gets the same row so the loading state does not jump.

#### 2. Opponent draw fly-in

**File**: `frontend/src/app/match-table/fx/*`, `hand-slot.css` keyframes (reused)

**Intent**: The computer's draws are as visible as the player's.

**Contract**: An OPPONENT `DRAW` action flies a card back from the opponent deck pile into the last slot of the top-edge hand, using the same 0.6 s travel and stagger as the player's draw. The new back appears when the step state is applied at impact.

#### 3. Budget cue

**File**: `frontend/src/app/match-table/status-panel/*`, `fx/*`

**Intent**: Budget gains are noticeable, for both sides.

**Contract**: A `BUDGET` action whose `current` rose since the before-view plays a glow on that side's budget (a new `FxCue` role `budget` on the status panel) and a `+N` budget float. The player's newly filled pips animate in. Turn-start growth and BUDGET_GAIN/BUDGET_MAX use the same cue.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- The `match-table.spec.ts` opponent-hand test (:1047-1062) is updated: the backs are in `.opponent-hand` above the opponent zone, not in `.aside.left`, and the count follows `handCount`
- An OPPONENT `DRAW` in a replay step produces a fly-in element, and a `BUDGET` increase produces a budget cue and a float, for both sides

#### Manual Verification:

- The computer's hand reads like a card hand at the top. The board still fits at 1280×720 and 1440×900 without scrolling
- The computer's draw and a Coffee (budget) play are clearly visible

**Implementation Note**: After this phase's automated checks pass, pause for the human's manual confirmation.

---

## Phase 6: Screenshot baselines, timing tune and manual pass

### Overview

Bring the e2e suite in line with the new layout and timing, then tune the durations by eye.

### Changes Required:

#### 1. E2E fixtures and replay test

**File**: `frontend/e2e/fixtures/*.ts`, `frontend/e2e/mock-match.ts`, `frontend/e2e/match-board.spec.ts`

**Intent**: The fixtures carry `actions`/`fxMs`/`bonusSeconds`, and the replay screenshot advances by the fixture's step `fxMs` instead of the hard-coded 700.

**Contract**: The `opponent-replay` test advances the clock by `opponentReplay.replay[0].fxMs`. Fixture steps use `actions: []` where no FX are wanted, so the static shots stay deterministic.

#### 2. Baselines

**File**: `frontend/e2e/__screenshots__/match-board.spec.ts/*`

**Intent**: Regenerate the 24 board baselines affected by the top-edge hand. `loading` also changes if the skeleton changed; `load-error` stays.

**Contract**: Run `npm run e2e:linux -- --update-snapshots` and review the diffs before committing.

#### 3. Timing tune

**File**: `game/FxTimings.java` (or `MatchRules`)

**Intent**: Adjust the durations from the manual pass. They are the only source, so the server and the SPA stay in step.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- The e2e suite passes against the regenerated baselines: `cd frontend && npm run e2e:linux`

#### Manual Verification:

- A full match against the computer: every play (yours and its) is noticed without reading the log, and the computer's turn does not feel sluggish
- Turn time: playing 3 cards shows +21 s on the countdown, and the turn does not end early on the server (no 409 after the visible countdown)
- No animation is left on screen after a language change, a reload mid-replay or the game-over overlay

**Implementation Note**: After this phase's automated checks pass, pause for the human's manual confirmation.

---

## Testing Strategy

### Unit Tests:

- **Backend**:
  - The projection of every action type, including area Hits, kills, no-op heals, traps and abilities
  - Hidden opponent draws
  - Silent events not changing the log or `logSize`
  - `durationMs`/`fxMs` per the timing table
  - Deadline = `Σ fxMs + limit + grace`
  - The bonus rules, including the cap and the reset
- **Frontend**:
  - `FxPlayer` sequencing, apply-at-impact, cancel and reduced motion
  - `fx-layer` rendering per effect class
  - Attacks on actions for both sides
  - Replay timing by `fxMs`
  - The countdown bonus
  - The opponent hand placement, the draw fly-in and the budget cue
- WAAPI is stubbed as in `match-table.spec.ts:2013-2025`. Rects stay jsdom zeros.

### Integration Tests:

- MockMvc: an end-turn response's steps carry `actions` and `fxMs`. A play response carries `actions`, `fxMs` and `turn.bonusSeconds`.
- Playwright: the static board baselines with the new layout, and the replay step advance by `fxMs`.

### Manual Testing Steps:

1. Play Force push on an enemy character, then on your own hero. The bolt goes the right way both times.
2. Play Flaky test on an enemy character. You see the orb and then the chain ring, the marker stays for 3 turns, and then it breaks free.
3. Heal a damaged character with Works on my machine (green +4), then an undamaged one (beam, no number).
4. Play Meeting with characters on both sides. The sweep crosses both boards, and the killed characters fade after they are hit.
5. End your turn and watch the computer: its reveals, attacks, draws into the top hand and budget cue, each step waiting for its animation.
6. Play 7 cards in one turn (use cheap cards). The bonus stops at +45 s.

## Performance Considerations

- Each action creates at most a few transient DOM nodes in one fixed overlay. Positions are computed once per action, not per frame.
- WAAPI and CSS transforms only, with no layout-affecting properties animated.
- A computer turn grows from about 0.7 s × steps to Σ `fxMs`, roughly 2–3 s for an event play. This is accepted as a user decision. The deadline compensates for it.

## Migration Notes

- No persistence: matches live in memory (`MatchStore`). Matches in progress during a deploy are lost as today. A stored `Entry` without `bonusSeconds` does not exist across restarts.
- The SPA and the API ship in one jar, so the new fields arrive together and no compatibility shim is needed.

## References

- Research: `context/changes/event-card-visuals/research.md`
- Attack FX to generalize: `frontend/src/app/match-table/match-table.ts:627-715`, `frontend/src/app/match-table/attack-fx/attack-fx.ts`
- Replay pipeline: `frontend/src/app/match-table/match-table.ts:1364-1404, 1544-1555`
- Deadline: `src/main/java/com/example/itcardbrawl/game/MatchService.java:137-161`
- Per-step extra-data precedent: `context/archive/2026-11-21-sensible-computer-opponent/reviews/impl-review.md:45`
- FX extraction follow-up: `context/archive/2026-11-22-prod-ui/follow-ups/review-fixes.md:14-16`

## Deviations from plan

Recorded after implementation (impl-review F3, 2026-11-30). The phase blocks above are left as planned.

- **`BudgetChanged` carries `previousCurrent`** (P1): `(side, affected, previousCurrent, current, max)`. It prices "BUDGET with current up" from the log. Since the review fix F1, the `BUDGET` action also sends `previous`, and the SPA floats `current − previous`, because a card's cost is paid without an event.
- **`CardFaceView.ability`** (P4, commit 4669438): the reveal shows the card's ability. An ability with no Hit still flies to the hero, without a number.
- **The reveal does not hand off** (P4, commit 262d629): the revealed card holds at the centre while its effects fly from it, then disappears as the state applies. Nothing flies into the board slot or the events pile.
- **The opponent hand is its own component** (P5): `match-table/opponent-hand/`, with a `landing` input that hides a back until its draw lands. There is also a new `--color-budget` token next to heal and trap.
- **Centred event drag** (P6 manual pass, user-directed, despite "Gestures stay"): a dragged targeted event parks at the board centre as the lifted card. The aim arrow runs from there, and its reveal starts at the centre. Characters and area events keep the ghost.
- **An end of turn that finishes the match returns its fragment** (P6 manual pass, user-directed): the player's finishing OVERTIME arrives as `actions`/`fxMs` of the end-turn response. After an automatic end of turn, the next `GET /current` carries them once. This goes against the P1 contract "actions empty for current/end-turn" in that one case.
- **The last replay step plays and is paid for** (impl-review F2, Fix A): the last step plays its actions (except the player's own DRAW, which the final view's fly-in shows) before the countdown starts. `FxTimings.replayMs` counts every step, so the allowance still equals the SPA's wait. This replaces "the last step is never rendered".
- **No timing tune** (P6): the manual pass accepted the starting `FxTimings` values unchanged.
- **E2E baselines**: 23 PNGs changed, not 24 + loading. `load-error` and the 1280×720 overlay shots (active events, graveyards) came out byte-identical.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Server — action list

#### Automated

- [x] 1.1 Backend tests pass: `./mvnw -B verify` — 241cfbf
- [x] 1.2 MatchViewTests covers every action type incl. area hits, trap, no-op heal, ability — 241cfbf
- [x] 1.3 Opponent DRAW actions never reveal the card (extended viewDoesNotRevealOpponentHandOrDraws) — 241cfbf
- [x] 1.4 Existing log text, logSize and LOG_LIMIT tests stay green unchanged — 241cfbf
- [x] 1.5 Field-set assertions updated for actions — 241cfbf

#### Manual

- [x] 1.6 Network tab shows readable actions for a computer turn with an event and an attack — 241cfbf

### Phase 2: Server — timing, replay allowance and card-play bonus

#### Automated

- [x] 2.1 Backend tests pass: `./mvnw -B verify` — 01cea78
- [x] 2.2 MatchServiceTests: deadline = Σ fxMs + limit + grace; bonus 7 s per card play, none for attack/end turn, cap 45 s, reset per turn — 01cea78
- [x] 2.3 MatchViewTests: durationMs per timing table and step fxMs = max(700, Σ) — 01cea78
- [x] 2.4 MatchControllerTests: turn.bonusSeconds 0 at turn start, 7 after one play — 01cea78

### Phase 3: SPA — FX layer, attacks for both sides, waiting replay, countdown bonus

#### Automated

- [x] 3.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 3bb3603
- [x] 3.2 Production build passes: `cd frontend && npm run build` — 3bb3603
- [x] 3.3 fx-player.spec covers sequencing, apply at impact, done, cancel, reduced motion — 3bb3603
- [x] 3.4 Attack animation spec on ATTACK actions for player and computer attacks — 3bb3603
- [x] 3.5 Playback specs advance by step fxMs — 3bb3603
- [x] 3.6 Countdown spec: bonusSeconds 7 adds 7 s, bar limit 52 — 3bb3603

#### Manual

- [x] 3.7 Computer attack animates like the player's attack — 3bb3603

### Phase 4: SPA — card reveal, projectiles, heal, sweep, abilities, trap marker

#### Automated

- [x] 4.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — c2654a2
- [x] 4.2 Production build passes: `cd frontend && npm run build` — c2654a2
- [x] 4.3 fx-layer.spec renders reveal, bolt, orb, beam, sweeps per zone, no float for 0-delta heal — c2654a2
- [x] 4.4 match-table.spec: trap chain marker, break-free cue, reveal for own and computer plays — c2654a2
- [x] 4.5 No hex literals in fx component CSS — c2654a2

#### Manual

- [x] 4.6 Damage, trap, heal, sweep and hero bolt look distinct for both sides — c2654a2
- [x] 4.7 Trap marker stays until expiry, then breaks free — c2654a2
- [x] 4.8 Reduced-motion look is acceptable — c2654a2

### Phase 5: SPA — opponent hand at the top edge, opponent draws, budget cue

#### Automated

- [x] 5.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — f9576e0
- [x] 5.2 Production build passes: `cd frontend && npm run build` — f9576e0
- [x] 5.3 Opponent-hand spec updated to the top-edge row — f9576e0
- [x] 5.4 Opponent DRAW fly-in and BUDGET cue specs for both sides — f9576e0

#### Manual

- [x] 5.5 Top-edge hand reads well and the board fits 1280×720 and 1440×900 — f9576e0
- [x] 5.6 Computer draw and a budget play are clearly visible — f9576e0

### Phase 6: Screenshot baselines, timing tune and manual pass

#### Automated

- [x] 6.1 Backend tests pass: `./mvnw -B verify` — e451910
- [x] 6.2 Frontend tests pass: `cd frontend && npx ng test --watch=false` — e451910
- [x] 6.3 Production build passes: `cd frontend && npm run build` — e451910
- [x] 6.4 E2E suite passes against regenerated baselines: `cd frontend && npm run e2e:linux` — e451910

#### Manual

- [x] 6.5 Full match: every play is noticed and the computer turn does not feel sluggish — e451910
- [x] 6.6 Three card plays show +21 s and the server does not end the turn early — e451910
- [x] 6.7 No FX left over after language change, reload mid-replay or game over — e451910
