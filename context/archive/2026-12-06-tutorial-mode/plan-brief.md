# Guided Tutorial Match — Plan Brief

> Full plan: `context/changes/tutorial-mode/plan.md`
> Research: `context/changes/tutorial-mode/research.md`

## What & Why

A guided first match for new players. It's a scripted match against the computer that walks them through budget, playing a card, attacking, events and ending a turn, and makes them meet every keyword, with hints on the board. Today there's nothing between the Rules screen and a real match, and the only earlier nod to new players is the 45 s turn limit.

## Starting Point

Computer and PvP matches share `MatchService`/`MatchStore`. The server publishes move legality as view flags (`playable`, `canAttack`) derived from `MatchEngine.legalMoves`. One random-weighted `ComputerOpponent` plays every computer turn. There is no tutorial code, no hint component, and only one localStorage key (language).

## Desired End State

A first-time visitor sees a lobby dialog where a talking head offers the tutorial (Play / Skip); a "Tutorial" menu entry is always there. The tutorial starts from a staged board, Developers vs Testers. In each step the mentor explains what to do, the relevant elements glow, and only the step's moves are possible. The opponent plays scripted rounds that show the remaining keywords. Then a farewell says the game is real, and the match continues against the normal computer.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| -------- | ------ | ---------------- | ------ |
| Script depth | Fully scripted until every mechanic is met, then a normal game | The player learns by doing, then plays for real | Research |
| Match kind | New `MatchMode.TUTORIAL` | Stays out of PvP logic and pvp-stats; existing checks compare to `PVP` | Research |
| Timer | 45 s limit and 3-timeout abandonment stay on | One rule set everywhere | Research |
| Step owner | The server decides the step and sends it on `MatchView` | Rules stay in Java; the SPA stays thin | Research |
| Done flag | localStorage, set at farewell, on Skip, resign or exit | No backend storage; a player who engaged isn't nagged | Research + Plan |
| Look | Talking head at the screen edge plus board highlights | Chosen over tooltips anchored to controls | Research |
| Pacing | Staged mid-game start (GUARD and OVERTIME already on the opponent's board, 4/4 budget) | Every keyword within ~3 player turns | Plan |
| Turn ends early | End turn blocked until the step allows it; a timeout makes the opponent pass and the step repeats | Keeps the script deterministic with the timer on | Plan |
| Strictness | Goal-based steps (any move meeting the goal) | Guided without being railroaded | Plan |
| Hands-on | Player plays RUSH, HEAL, targeted and lasting events, a budget gain, and attacks through a GUARD; opponent shows ON_PLAY_DAMAGE, OVERTIME, TRAP | Practise what players do most; watch the rest | Plan |
| Hint text | SPA i18n keyed by step id; card names and numbers as params | Follows the "no hardcoded UI text" rule; instant language switch | Plan |
| First-time prompt | Modal `<dialog>` in the lobby; the menu entry is always present | A real prompt with a one-click skip | Plan |
| Ending | Farewell step, play out, the usual result overlay | Hands straight into a real match | Plan |
| Factions | Fixed Developers vs Testers | Covers every keyword cheaply | Plan |
| Portrait | Original stylised SVG by the agent | No external asset; matches the existing SVG art | Plan |
| After the hand-over | Normal `ComputerOpponent` | No difficulty levels (an earlier decision) | Plan |

## Scope

**In scope:**
- Backend: `MatchMode.TUTORIAL`, a staged position, `TutorialScript` steps and opponent rounds, the move gate, the opponent seam, timeout carry-over, `POST /api/matches/tutorial`, `MatchView.tutorial`.
- SPA: the `ui/talking-head` component and SVG portrait, tokens, the lobby dialog and menu entry, the localStorage flag, board highlights, End-turn gating, PL/EN step texts.
- Tests: backend walkthrough, timeout and view tests, SPA specs, Playwright baselines.

**Out of scope:** backend "done" storage, PvP or stats changes, faction choice in the tutorial, opponent difficulty, timer changes, anchored tooltips, a separate route, engine or catalog changes.

## Architecture / Approach

`TutorialScript` (in `game/`) builds the staged `Match` and defines the steps (goal → allowed moves, highlights, `endTurnAllowed`) and the opponent's scripted rounds. `TutorialProgress` on `MatchStore.Entry` tracks the step and the completed rounds atomically with the match. `MatchService` gates moves by the step and advances it. A single `opponentTurn` helper picks the scripted round, a pass after a timeout, or `ComputerOpponent`. The renderer filters `legalMoves` by the same allowed set, so the board's existing flags restrict the UI, and adds a `TutorialView`. The SPA shows the talking head when the board is idle and maps highlights onto the existing elements with a global `.tutorial-highlight` class.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| ----- | ---------------- | -------- |
| 1. Tutorial match on the server | Start, store and render a staged TUTORIAL match (stub step) | Threading a new `Entry` field through every copier |
| 2. Scripted lesson | Steps, move gate, scripted rounds, timeout carry-over, farewell and hand-over, plus the walkthrough test | Script tuning: every step must stay legal and keyword coverage must hold |
| 3. Lobby offer | Talking head and portrait, first-time dialog, menu entry, flag, start flow, lobby baselines | Modal dialog focus and testing in jsdom; baseline churn |
| 4. Board coaching | Bubble on the table, highlights, End-turn gating (including countdown zero), done flag, step texts, board baselines | The client's auto end turn colliding with the server gate |

**Prerequisites:** branch `tutorial-mode` off `main` (d71b9b5); Docker for `npm run e2e:linux`.
**Estimated effort:** ~4 sessions, one per phase; phase 2 is the largest.

## Open Risks & Assumptions

- The draft script's numbers (HP, budget, staged cards) are tuned by the walkthrough test. If coverage fails, adjust the staged position, not the rules.
- After a timeout the player has more budget and cards than the script expects. The goal-based steps absorb that, along with two safety nets: an illegal scripted opponent move is skipped, and a player step with no allowed move is skipped, so End turn is always reachable and the player can't be forced into an abandonment loss. The timeout test covers both.
- The untracked `dialog-test-helper.ts` is assumed usable for the lobby dialog specs. If it belongs to other work, copy the stub pattern.

## Success Criteria (Summary)

- A new player is offered the tutorial once, can skip it, and can always replay it from the menu.
- Following the mentor, the player uses every core mechanic and meets every keyword within a few turns, and cannot go off script while it runs.
- The tutorial ends in a real match against the normal computer, and nothing else (computer matches, PvP, stats) behaves differently.
