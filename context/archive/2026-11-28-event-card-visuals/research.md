---
date: 2026-11-28T09:14:46+01:00
researcher: Claude (Opus 5.5) for Mateusz Masalski
git_commit: ded9575d8b48cce19e6433e7e6183ace1f8beb09
branch: card-art-cartoon
repository: ITCardBrawl
topic: "Make event-card plays noticeable: projectiles for damage/trap events, a heal animation for heal events"
tags: [research, ui, match-table, event-cards, fx, animation, replay, api-view]
status: complete
last_updated: 2026-11-28
last_updated_by: Claude (Opus 5.5)
last_updated_note: "User decisions on Open Questions 1-6. The scope grows: computer attacks, card reveal + projectile from the card, sweeps, budget and draw animations for both sides, the opponent hand, waiting replay steps and +5-10 s per card played. Added turn-timer, draw, opponent-hand and budget findings (follow-up section)."
---

# Research: Noticeable event-card plays (projectiles and a heal animation)

**Date**: 2026-11-28T09:14:46+01:00
**Researcher**: Claude (Opus 5.5) for Mateusz Masalski
**Git Commit**: ded9575d8b48cce19e6433e7e6183ace1f8beb09
**Branch**: card-art-cartoon
**Repository**: ITCardBrawl

## Research Question

From `change.md`: right now it is hard to notice when somebody (the player or the computer) plays an
event card. We want a projectile (one or two) that shows the target visually, looking different
for damaging and trapping cards, and a healing animation (not necessarily a projectile) for healing
cards. What does the codebase offer to build on, and what is missing?

Paths are relative to the repository root. `BE:` = `src/main/java/com/example/itcardbrawl/`,
`FE:` = `frontend/src/app/`.

## Summary

- **No event FX exist today, for either side.** Playing an event only swaps in the new state
  (`FE:match-table/match-table.ts:1233-1239`, `sendPlay` passes no `onResult`). The only FX on the
  table belong to the player's own attack: `FxDirective` lunge/hit plus `DamageFloats`
  (`FE:match-table/attack-fx/attack-fx.ts`). It skips itself whenever the response has a replay
  (`match-table.ts:663`), and no FX run during computer replay steps.
- **The client cannot reliably tell what an event hit.** The backend records a structured
  `MatchEvent.EffectApplied(side, card, effect, targetCharacter, targetPlayer)`
  (`BE:game/MatchEvent.java:25-26`, logged at `BE:game/MatchEngine.java:128`). The view only exposes
  it as localized log text (`BE:api/MatchView.java:37`), plus `lastEvent` = `{instanceId, name,
  effects}` with **no target** (`BE:api/MatchView.java:267-276`). No component reads `lastEvent`; the
  only references outside specs are the type declarations at `FE:game/match.ts:171, 185`. `ReplayStep`
  carries no action descriptor (`FE:game/match.ts:215-223`). Working out the target by diffing states
  fails for kills (the character is gone), for no-op heals and for overlapping effects.
- **Recommended data change (precedent exists):** add a structured, per-response / per-replay-step
  list of the effects applied (source side, card id/instanceId, kind, scope, amount, target
  instanceId or side). The same gap already blocks animating computer attacks. prod-ui deferred it as
  "send `MatchEvent.Attacked` per step" (`context/archive/2026-11-22-prod-ui/change.md:19`). Adding
  `ReplayStepView.reason` is the precedent for per-step extra data
  (`context/archive/2026-11-21-sensible-computer-opponent/reviews/impl-review.md:45`).
- **The effect taxonomy maps cleanly to the three visuals the user asked for**, with only one heal
  and one trap card in the catalog:
  - damage: `DAMAGE`, `PLAYER_DAMAGE`
  - trap: `TRAP` (`tst-flaky-test` only)
  - heal: `HEAL` (`dev-works-on-my-machine` only)

  Area scopes (`ENEMY_BOARD`, `ENEMY_ALL`, `ALL_BOARDS`, `OWN_BOARD`) mean "one projectile" is not
  always enough. A TARGET damage or heal can hit **either** side's characters or heroes
  (`BE:game/MatchEngine.java:98-110`), so the direction cannot be assumed.
- **Reusable frontend pieces:**
  - `aim-arrow`'s quadratic arc, a ready flight path (`FE:match-table/aim-arrow/aim-arrow.ts:7-9, 41-48`)
  - `fxElement`/`centre()` for screen positions (`match-table.ts:648-656, 1621`)
  - `prefersReducedMotion` (`attack-fx.ts:25-28`)
  - the fixed, click-through overlay pattern at z 15/16 (`aim-arrow.css:2-7`, `damage-floats.css:2-7`)
  - `DamageFloats`, which can show damage and heal numbers
  - the WAAPI test stub (`match-table.spec.ts:2013-2025`)

## Detailed Findings

### 1. Event effects in the domain (backend)

- `Effect(EffectKind kind, EffectScope scope, int amount)` (`BE:game/Effect.java:7`). `EffectKind` is
  at `BE:game/EffectKind.java:9-25`. Immediate kinds apply on play; modifier kinds (`immediate=false`)
  act only while the event is active (`EffectKind.java:42-48`).
- Event cards by visual class (`src/main/resources/game/factions.json`). All 16 lines matching `"EVENT"` in
  that file are listed:

  | Visual class | Kind / scope | Cards |
  |---|---|---|
  | Damage, single target | DAMAGE / TARGET | `dev-force-push` (:30, 3), `tst-edge-case` (:38, 4) |
  | Damage, area | DAMAGE / ENEMY_BOARD, ENEMY_ALL, ALL_BOARDS | `dev-legacy-refactor` (:32, plus ATTACK −2 lingering), `tst-production-bug` (:43, also hits the enemy hero), `neu-meeting` (:53, also hits own board) |
  | Damage, hero | PLAYER_DAMAGE / OPPONENT | `tst-vague-bug-report` (:36), `neu-deadline` (:54), `neu-daily-standup` (:47, plus DRAW) |
  | Heal | HEAL / TARGET | `dev-works-on-my-machine` (:27, 4), the only heal event |
  | Trap | TRAP / TARGET, duration 3 | `tst-flaky-test` (:41), the only trap |
  | No projectile-shaped effect | ATTACK, HEALTH, GUARD, RUSH modifiers; DRAW, BUDGET_* | `dev-friday-hotfix`, `tst-regression`, `neu-requirements-change`, `neu-sprint-planning`, `dev-stackoverflow`, `neu-coffee` |

- **A trap is a lingering modifier, not something that fires later.** Playing TRAP does nothing at
  that moment (`BE:game/MatchEngine.java:147-149`). The card becomes an `ActiveEvent(card, turnsLeft,
  targetId)` (`MatchEngine.java:323-326`). While it is active the target is `trapped`
  (`BE:game/CharacterStats.java:38, 50`): it cannot attack, cannot be attacked or targeted, and loses
  Guard (`MatchEngine.java:100, 263-276`). It expires through `EventExpired` (`MatchEngine.java:425-438`).
  So the "trap" moment to animate is the play itself, and optionally its expiry. There is no
  "sprung" trigger.
- Targeting: only TARGET-scope effects take a target (`MatchEngine.java:88-90`). Legal targets are
  untrapped characters on **both** boards, plus both heroes when every targeted effect is DAMAGE/HEAL
  (`MatchEngine.java:98-110`). So a trap targets a character only.
- Character on-play abilities (`HEAL`, `ON_PLAY_DAMAGE` in `BE:game/AbilityKeyword.java:12-13`) are
  not events. They log `AbilityTriggered` and are out of the stated scope. They could reuse the same
  visuals later.

### 2. What the API view exposes about recent actions

- `MatchView(matchId, status, turn, player, opponent, result, log, replay)`
  (`BE:api/MatchView.java:34-35`).
  - `log` is `LogEntryView(side, text, reason)`, localized text only, capped at 100 entries
    (`MatchView.java:37`).
  - `replay` is a list of `ReplayStepView(turn, status, result, player, opponent, logSize, reason)`
    (`MatchView.java:58-66`).
- `lastEvent` (`PlayerView`/`OpponentView`, `MatchView.java:114, 130`) is the side's most recent EVENT
  `CardPlayed`, searched backwards through that state's log (`MatchView.java:267-276`). Because
  `ReplayStepView.of` builds `PlayerView.of(step, …)` from each step's own state (`MatchView.java:63-65`),
  each step's `lastEvent` reflects that step (inferred from the code; no test inspected for it).
  It has no target, no amount actually dealt and no turn stamp, and it persists across turns. A
  changed `instanceId` is the only "new play" signal.
- The structured `EffectApplied`, `HpChanged`, `CharacterDefeated` and `CardPlayed` events exist
  server-side (`BE:game/MatchEvent.java:20-45`). They reach the client only through
  `MatchLogFormatter` text (`BE:api/MatchLogFormatter.java:34`, effect lines near 131-141).

### 3. How state reaches the table, player vs computer

- Every game call returns one `MatchView` (`FE:game/game.service.ts:41-70`). `move()` subscribes,
  calls `show(match)` and then an optional `onResult` (`match-table.ts:1315-1356`).
- **Player event play:** `POST /api/matches/{id}/play` with `{turn, instanceId, target}`
  (`BE:api/MatchController.java:83-88, 140-157`). It returns the full view with an empty replay
  (`BE:game/MatchService.java:68-72`). On the client, the target element is known when the play is
  sent: `dropTarget()` gives `{instanceId, side, element}` (`match-table.ts:1626-1645`), and a click
  goes through `selectedEvent` → `playOn`. So a human-side projectile could be done client-only, the
  way `attack()` snapshots rects before the request (`match-table.ts:627-645`).
- **Computer event play:** `ComputerOpponent.playTurnSteps` returns one state per move
  (`BE:game/ComputerOpponent.java:70-85`). `MatchService.endPlayerTurn` builds the replay
  (`MatchService.java:137-145`). The replay can arrive from `end-turn`, from `start` (computer first)
  and from `current` (timeout) (`MatchController.java:60-81, 97-101`). On the client, `show()` plays
  the steps 700 ms apart (`REPLAY_STEP_MS`, `match-table.ts:66-70, 1364-1405`). Each step goes through
  `stepView()` → `setMatch()` (`match-table.ts:1543-1554`), which does no FX diffing. **This is where
  computer-event FX would hook in**, one cue per step, ideally from a new per-step effect descriptor.
- An FX longer than the step interval would overlap the next step. Attack FX run up to
  `ATTACK_FX_MS = 1200` (`attack-fx.ts:116`), while `REPLAY_STEP_MS` is 700. Event FX shown during the
  replay need to fit inside a step, or the step needs to wait for them. Earlier changes chose to keep
  `REPLAY_STEP_MS` unchanged (`context/archive/2026-11-21-sensible-computer-opponent/plan.md:42`).

### 4. Reusable FX building blocks (frontend)

- `FxDirective` (`[appFx]`, `attack-fx.ts:35-53`) runs WAAPI keyframes on a host element, cancels them
  on cleanup, sets `data-fx` (the spec hook) and no-ops when reduced motion is on or `animate` is
  missing. Its roles are `'lunge' | 'hit'` (`attack-fx.ts:10`). The hit flash uses
  `var(--color-danger)`.
- `DamageFloats` (`attack-fx.ts:122-134`, `damage-floats.css`) is a fixed full-viewport layer at
  z-index 16. It already renders `−N` and is a natural home for `+N` heal numbers (it would need a
  sign/variant).
- `AimArrow` (`FE:match-table/aim-arrow/aim-arrow.ts`) draws a fixed SVG overlay at z-index 15 with
  a quadratic arc whose control point is 0.3 × distance, clamped to 40–200 px (`:7-9, :41-48`). A
  projectile can follow the same curve, for example with SVG `offset-path` or by sampling the
  quadratic in WAAPI keyframes. Event targeting currently has **no** aim arrow; it exists only for
  attackers (`match-table.ts:353-354, 529-533`).
- Positions come from `getBoundingClientRect()` on `.zone.{side} .character[data-instance-id]` or
  `app-status-panel.status.{zone}` (`match-table.ts:648-656`). The board is CSS-`zoom`ed by
  `--ui-scale`, so fixed overlays work in screen px. Transforms on zoomed elements are divided by
  `uiScale` (`match-table.ts:681-683`).
- Killed characters leave the board through `(animate.leave)`, which is delayed by `IMPACT_MS` while an
  attack FX runs (`match-table.ts:705-707`). Event damage that kills needs the same delay, or the
  target disappears before the projectile lands.
- The source point for a projectile could be the playing side's status panel / hero, the lifted card
  (player side, `FE:match-table/lifted-card/*`) or the opponent's hand (`side-cards`). No source is
  defined today; this is a design choice.

### 5. Design tokens and motion conventions

- `--color-danger: #e5484d` (`frontend/src/styles.css:26`) and `--color-attack: #ffd166` (`:24`)
  exist. **No heal (green) or trap colour token exists**; the AGENTS.md UI rules forbid hex in
  component CSS, so new tokens go in `styles.css`.
- There are no motion, duration or z-index tokens. The durations are constants in TS/CSS
  (`attack-fx.ts:16-22, 113-116`), and the z-index values are literals: aim-arrow 15, floats 16,
  drag-ghost 20.
- Every inspected animated component honours `prefers-reduced-motion`: attack-fx, aim-arrow,
  lifted-card, drag-ghost, drop-zone, floats (fade fallback).

### 6. Tests

- `match-table.spec.ts` `describe('attack animation')` (`:2010-2140`):
  - stubs `HTMLElement.prototype.animate`
  - asserts the `[data-fx]` attributes and `app-damage-floats .damage` text
  - covers reduced motion by overriding `matchMedia`
  - leaves `getBoundingClientRect` unmocked (jsdom returns zero rects)
- Replay specs use fake timers and the `REPLAY_STEP_MS` token (`match-table.spec.ts:277, 2204-2225`).
- Backend view tests use MockMvc (`*Tests.java`). A new structured field on `MatchView` /
  `ReplayStepView` would be covered there.
- The Playwright screenshot suite has strict tolerances and a frozen clock
  (`context/archive/2026-11-22-prod-ui/change.md:22`, `plan.md:642`). New FX must not show up in
  static baselines.

## Code References

- `BE:game/MatchEvent.java:25-26` - `EffectApplied(side, card, effect, targetCharacter, targetPlayer)`: the data the FX need
- `BE:game/MatchEngine.java:98-110, 122-132, 147-149` - legal targets; `applyEffect` logs EffectApplied; TRAP is a no-op on play
- `BE:api/MatchView.java:34-66, 267-276` - view, replay step, `lastEvent` (no target)
- `BE:game/ComputerOpponent.java:70-85`, `BE:game/MatchService.java:137-145` - replay steps
- `FE:game/match.ts:70-75, 171, 185, 215-223` - `PlayedEvent`, `lastEvent`, `ReplayStep`
- `FE:match-table/match-table.ts:627-707` - attack snapshot → `playAttack` → cues/floats; leave delay
- `FE:match-table/match-table.ts:1233-1239, 1315-1405, 1543-1554` - `sendPlay`, `move`/`show`/replay, `stepView`
- `FE:match-table/attack-fx/attack-fx.ts:10-134` - FxCue, FxDirective, prefersReducedMotion, DamageFloats
- `FE:match-table/aim-arrow/aim-arrow.ts:7-48` - arc geometry
- `frontend/src/styles.css:24-26` - attack/danger colour tokens

## Architecture Insights

- The game rules live in Java and the SPA stays thin (AGENTS.md). That argues for the backend
  **describing** what happened (a structured effect list) and the SPA only **rendering** it, rather
  than the SPA re-deriving targets by diffing states.
- One structured "applied effects / attacks per step" field would serve both this change and the
  deferred computer-attack animation. This is a load-bearing API name: register it in
  `docs/reference/contract-surfaces.md` when it is planned.
- prod-ui's F7 follow-up recommends extracting the attack FX and gesture layer out of
  `match-table.ts` (`context/archive/2026-11-22-prod-ui/follow-ups/review-fixes.md:14-16`). Adding
  event FX in place would grow that component further. A table-scoped FX service/component is the
  natural seam.

## Historical Context (from prior changes)

- `context/archive/2026-11-20-first-full-match/plan.md:40` and
  `context/archive/2026-11-20-event-cards/plan.md:44`: animations were explicitly out of scope at the
  time. Still accurate for those changes; this change reopens the topic.
- `context/archive/2026-11-22-prod-ui/change.md:19`: player-only attack animation; computer attacks are
  not animated because `ReplayStep` has no attacker/target, and sending `MatchEvent.Attacked` per step
  is a follow-up. The 'Ostatnio zagrane' block was removed and the `lastEvent` field kept. Both are
  still accurate in the current code (no component reads `lastEvent`).
- `context/archive/2026-11-20-first-full-match/follow-ups/review-fixes.md:3-7` (F4): "Duration-0 events
  vanish with no visible trace". This is the same user pain, reported earlier.
- `context/foundation/prd.md:69, 95` (FR-006): "gracz widzi, co komputer zagrał i dlaczego zmienił się
  stan gry". The change directly serves FR-006.
- `context/archive/2026-11-21-sensible-computer-opponent/plan.md:42`: `REPLAY_STEP_MS` is kept
  unchanged, with no skipping.

## Related Research

- `context/archive/2026-11-22-prod-ui/research.md` - the token and component layer that the FX must use
- `context/changes/ui-remaining-screens/research.md` - reduced-motion convention for `.loading`

## Open Questions (original; answered in the follow-up below)

1. **Data source:** add a structured per-response / per-step effect list to the API (recommended;
   could also cover the deferred computer attacks), or keep it client-only by diffing states
   (fragile; computer events are ambiguous)? Should computer attacks join this change's scope?
2. **Projectile origin:** the casting hero's status panel, the lifted card (player) or the
   opponent's hand? Should the played event card be briefly shown face-up, as a "cast" reveal, so
   that computer plays are noticeable even without a target?
3. **Area effects** (`ENEMY_BOARD`, `ENEMY_ALL`, `ALL_BOARDS`, `OWN_BOARD`): one projectile per hit
   target ("projectile or two"), a sweep, or a board-wide flash? `PLAYER_DAMAGE` aims at the enemy hero.
4. **Modifier-only events** (Friday hotfix, regression, requirements change, sprint planning, draw and
   budget cards): do they get any "cast" feedback, or are they out of scope?
5. **Trap visual:** a projectile on play plus a persistent marker on top of the existing `trapped`
   chip? Should the expiry animate?
6. **Timing during replay:** the FX must fit inside the 700 ms step, or the step should wait for the
   FX; the latter reopens the earlier `REPLAY_STEP_MS` decision.
7. **New tokens:** heal and trap colours, and possibly motion/z-index tokens for the FX layers.

## Follow-up 2026-11-28: user decisions and the new areas they open

### Decisions (the user's answers to the open questions above)

| # | Question | Decision |
|---|---|---|
| D1 | Data source / computer attacks | Computer attacks are animated **the same way** as the player's. This implies the structured per-step data, because only the server knows who attacked whom. |
| D2 | Origin | The played card is **shown face-up briefly**, and the projectile **starts from that card**. |
| D3 | Area effects | A **sweep**. |
| D4 | Modifier / utility events | Budget gains get an animation. A computer draw uses **the same draw animation as the player's**, so it is visible. Show the **opponent's hand "like Hearthstone"**, i.e. face-down along the opponent's edge of the board. |
| D5 | Trap | The trap animation **stays until the effect expires**. Read as: a persistent trap visual on the target for as long as `trapped` holds. The sentence followed the draw/hand remarks, so the plan should confirm it refers to the trap. |
| D6 | Replay timing | **The step waits** for the FX. This supersedes the earlier "`REPLAY_STEP_MS` unchanged" (`context/archive/2026-11-21-sensible-computer-opponent/plan.md:42`) for steps that carry FX. |
| D7 | New rule (not asked) | **Each card played adds 5–10 s** to the player's turn time, so the animations do not eat into playing time. |

### Turn timer: how it works now (affects D6, D7)

- The limit is `TURN_LIMIT = 45 s`, plus `TURN_GRACE = 3 s` and `REPLAY_STEP = 700 ms`, which mirrors
  the SPA (`BE:game/MatchRules.java:34-40`).
- **The server owns the deadline.** It is set once when the player's turn starts: `now + TURN_LIMIT +
  replaySteps × REPLAY_STEP + TURN_GRACE` (`BE:game/MatchService.java:22-25, 153-161`). It is stored in
  `MatchStore.Entry.playerTurnDeadline` (`BE:game/MatchStore.java:29-43`). A move within the turn
  keeps the same deadline (`current.withMatch(after)`, `MatchService.java:107`; `Entry.withMatch`,
  `MatchStore.java:42-43`). Expiry is checked lazily on the next request (`MatchService.java:88-94,
  148-149`).
- **The SPA counts down on its own.** `TurnView.timeLimitSeconds` is the constant 45
  (`BE:api/MatchView.java:85-95`). The client starts `secondsLeft = limit` when a new turn's view
  arrives and ticks it with `setInterval`. A later response for the **same** turn does not reset or
  adjust it (`match-table.ts:1464-1484`). At 0 it ends the turn itself (`timeUp`, `:1490-1500`).
- **Consequences:**
  - **D7 needs changes on both sides.** The server must push `playerTurnDeadline` forward on
    every `Move.Play` (not on attacks, unless the plan decides otherwise; "each card played"). The
    view must tell the client how much time is left, because today the client never re-reads it
    within a turn. One option is a `secondsLeft` field (or a bonus) in `TurnView`; the countdown
    would then re-sync on each response. The 5–10 s range has to become one rule: a constant, a
    value per card, or the measured FX length.
  - **D6 couples to the server deadline.** The server allows `replaySteps × 700 ms` for the computer's
    replay. If steps wait for FX, the server has to allow the longer playback, for example a
    per-step duration derived from the step's effects, or a generous constant. Otherwise the
    player's turn on the server starts losing time before the client's countdown starts. The SPA
    already starts counting only after the replay ends (`match-table.ts:287-288, 1374`).

### Draw animation, player vs computer (D4)

- **Player:** `setMatch` diffs hand `instanceId`s against `seenHand` and marks new ones as `drawn`
  (`match-table.ts:1410-1427`). `aimDraws` points each drawn card's fly-in at
  `.aside.right .deck-pile` via `--draw-x/--draw-y` (`:1430-1448`). The CSS keyframes
  `draw-travel/face/back` take 0.6 s plus a 0.12 s stagger (`FE:match-table/hand-slot/hand-slot.css`).
- **Opponent:** the hand is only `handCount: number` (`FE:game/match.ts:181`). It is rendered as a
  row of card backs inside the left aside's `app-side-cards`, next to the opponent's deck pile
  (`FE:match-table/side-cards/side-cards.html:1-7`, `match-table.html:353-357`). The backs are tracked
  by index, so when the count grows the new last back plays `back-pop` (0.35 s, a small pop, no
  travel from the deck) (`side-cards.css:30-32, 82-87`). There is no fly-in from the deck.
- The server logs `MatchEvent.CardDrawn(side, card)` and `CardBurned` (`BE:game/MatchEvent.java:15, 19`).
  For the opponent, a `handCount` diff between consecutive replay steps is enough to drive a
  face-down fly-in. No card identity is needed, and none may leak, because the opponent's hand never
  leaves the server (`BE:api/MatchView.java:30-31`).
- **"Hand like Hearthstone"** is a layout change. It moves the opponent's face-down hand from the
  side column to a fanned row along the top edge of the board, mirroring the player's hand. That
  touches the prod-ui board grid and therefore the Linux screenshot baselines
  (`context/archive/2026-11-22-prod-ui/change.md:22`). Whether to keep the side-column backs as well is
  a plan-level choice.

### Budget animation (D4)

- Budget is `BudgetView {current, max}` on both sides (`FE:game/match.ts:165, 179`). It is shown in
  `app-status-panel`: the text `current/max` for both sides, and pips for the player
  (`FE:match-table/status-panel/status-panel.html:11-13`, `status-panel.ts:33, 53`). It has no
  animation today.
- `BUDGET_GAIN` (`neu-coffee`) and `BUDGET_MAX` (`neu-sprint-planning`) are the events that change
  it (section 1). A before/after diff of `budget` is unambiguous here: the same panel, numbers only.
  So a "pips fill / panel glow" cue does not strictly need the structured effect list. It could still
  use the list for consistency.

### Updated open questions for /10x-plan

1. **Per-step data shape:** one ordered list per response/step of `{kind: ATTACK | EFFECT | DRAW |
   …, side, sourceInstanceId/cardId, effect kind+scope+amount, target instanceId | side}`. Name it,
   and register it in `docs/reference/contract-surfaces.md`.
2. **D7 rule:** a fixed bonus (for example 7 s), a value per card, or the FX length? Does it apply
   to every card play (characters too) or only to event cards? Is there a cap so a turn cannot grow
   without limit? Does an attack count?
3. **D6 server allowance:** how does the server compute the replay duration once steps are variable?
4. **Opponent hand layout:** move the backs to the top edge of the board, or duplicate them there?
   This affects the screenshot baselines.
5. **D5 confirmation:** a persistent trap visual on the target until expiry. Anything at expiry itself?
6. **Card reveal (D2) for character plays by the computer:** does the face-up reveal apply to
   computer character plays as well, or only to events?
