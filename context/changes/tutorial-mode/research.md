---
date: 2026-12-06T10:50:54+01:00
researcher: Claude (Opus 5.5) for Mateusz Masalski
git_commit: d71b9b533166760f8c4da12bb7cc2ef04fa5b83b
branch: tutorial-mode
repository: ITCardBrawl
topic: "Guided tutorial match: what exists to build a scripted first match vs the computer with board hints"
tags: [research, tutorial, match-service, match-factory, computer-opponent, match-table, i18n, rules]
status: complete
last_updated: 2026-12-06
last_updated_by: Claude (Opus 5.5)
last_updated_note: "User decisions on the seven open questions recorded under Decisions (2026-12-06)"
---

# Research: Guided tutorial match for new players

**Date**: 2026-12-06T10:50:54+01:00
**Researcher**: Claude (Opus 5.5) for Mateusz Masalski
**Git Commit**: d71b9b5 (merge of PR #8 into `main`)
**Branch**: tutorial-mode
**Repository**: ITCardBrawl

## Research Question

Tutorial mode as a guided first match: a scripted match vs the computer that walks a new player through playing a card, attacking, events, budget and ending a turn, with hints on the board. What does the codebase offer to build it on, what is missing, and which earlier decisions constrain it?

## Summary

No tutorial code or earlier decision exists. Searches of `context/` for tutorial, onboarding, hint, help, new player (pl and en) found only this change's `change.md`. The PRD neither asks for a tutorial nor excludes one (`context/foundation/prd.md:134-140` Non-Goals).

The building blocks exist, but each "scripted" part is missing:

- **Backend start path:** `POST /api/matches` → `MatchService.start` → `MatchFactory.create` (`api/MatchController.java:69-85`, `game/MatchService.java:83-103`). The deck shuffle and the starting side both come from the single injected `SecureRandom` bean (`game/GameConfig.java:84-86`, `game/MatchFactory.java:60,75-84`). No production path creates a match from a fixed deal or position. Tests do it by building `Match` records directly and storing them (`MatchServiceTests.java:255-268`). The same records could back a tutorial factory.
- **Opponent:** one singleton `ComputerOpponent` plays every computer match with weighted-random choice (`game/ComputerOpponent.java:96-141`, `:130`). It can't be swapped per match: `MatchService` holds one instance (`MatchService.java:49`) and `Participant.Computer` has no fields. Its `playTurnSteps(Match) → List<Match>` contract (`:70-85`) is the natural seam for a scripted opponent.
- **Match kind:** `MatchMode` has exactly two values, `COMPUTER` and `PVP` (`game/MatchMode.java`). It reaches the SPA as `MatchView.mode`. One `MatchView.of` overload derives the mode as `humanSides.size() > 1 ? PVP : COMPUTER` (`api/MatchView.java:79`). Two inspected call sites compare against `PVP` (`MatchService.java:140`, `RematchService.java:162`), and `MatchStore.java:79` builds PvP entries. A tutorial needs either a third mode or a flag, and each of these places checked.
- **Timer and abandonment:** computer matches get a 45 s turn limit (`MatchRules.java:40`) and abandonment after 3 timeouts (`:58`). Server expiry is skipped when `turnDeadline` is null (`MatchStore.java:113-114` `isTimedTurn`). The SPA countdown is driven separately by `TurnView.timeLimitSeconds` (`api/MatchView.java:157`), so turning the timer off for a tutorial touches both.
- **Hints:**
  - The computer already explains each of its moves: a `MoveExplained` log entry, shown in the SPA as `ReplayStep.reason` / `.move-reason`.
  - Nothing exists to point at a board element. There is no tooltip, popover or coach-mark component (frontend greps for tooltip, popover, coach, anchor-name). There are no `id`, `data-testid` or `data-hint` attributes in match-table templates; only `data-faction` and `data-instance-id` were found.
  - The table's idle/busy state is a protected method (`match-table.ts:1463-1465`), not a public signal.
- **Persistence:** "tutorial done" has no home today. There is no database dependency in the pom, all state is in memory (`MatchStore.java:212-214`), and `/api/me` returns only provider, name and avatar (`api/MeController.java:95-103`). Client storage has one localStorage key (`itcardbrawl.language`). The unmerged `pvp-stats` change would add Postgres with a `players` table (`context/changes/pvp-stats/change.md:12`).

## Detailed Findings

### Backend: starting and running a computer match

- `POST /api/matches {factionId}` → 201 `MatchView`; 400 unknown faction, 409 while in a PvP match (`api/MatchController.java:69-85`, request record `:122`). Moves are STOMP frames over `/api/ws` (`config/WebSocketConfig.java:32`), handled in `api/MatchMessageController.java` (`match.play` :68, `match.attack` :80, `match.end-turn` :87, `match.resign` :94).
- `MatchService.start` (`game/MatchService.java:83-103`, synchronized):
  - it refuses while the player is in PvP;
  - it builds the match via `factory.create`, then `Entry.computer`;
  - if the computer starts, it plays the computer's turn at once and returns it as `replay` (`:93-97`);
  - it then sets the deadline, saves, and publishes `RematchService.Started`.
- `MatchFactory.create(factionId)` (`:32-39`): the computer gets the other playable faction. The private `create(Faction, Faction)` (`:56-73`):
  - shuffles each deck (`:75-84`);
  - picks the starter with `random.nextBoolean()` (`:60`);
  - numbers the second-player bonus card after both decks (`:62-63`);
  - deals 5 cards, budget 1/1 for the starter and 0/0 plus the bonus card for the other side, HP 30 (`:90-97`).
- `MatchStore` keeps one current match per player and `save` replaces the previous one (`game/MatchStore.java:220-230`). `Entry` carries `mode`, `sides`, `turnDeadline`, `consecutiveTimeouts` and `version` (`:43`).
- A tutorial match started through the same store therefore replaces the player's computer match. A PvP match blocks it with 409, per the `requireNotInPvp` path in `start`. This follows the pvp decision "one active match per user" (`context/archive/2026-12-03-pvp/plan-brief.md:38`).

### Backend: the computer opponent

- `ComputerOpponent.playTurnSteps` (`game/ComputerOpponent.java:70-85`) loops over moves until the turn changes, logging `MatchEvent.MoveExplained` before each move. `decide` (`:96-141`) takes a winning move, drops non-improving moves, and otherwise samples by `exp((score − best)/T)` with the shared random (`:130`).
- It is invoked from `MatchService.start` (`:94`) and `MatchService.endTurn` (`:378-381`) whenever the active side is not human.
- **Decision on record:** difficulty levels and deeper lookahead are out of scope (`context/archive/2026-11-21-sensible-computer-opponent/plan-brief.md:43`). A scripted or easier tutorial opponent is new ground, not a reversal of a rule.

### Backend: deadlines

- Limits: `TURN_LIMIT` 45 s (`game/MatchRules.java:40`), plus grace, card-play bonus and cap (`:134-152`); `ABANDON_AFTER_TIMEOUTS` 3 (`:58`).
- `MatchService.deadline` (`:396-405`) sets the deadline and `timeOut` (`:355-366`) applies it. `move` and `current` also check it lazily (`:204`, `:316`).
- `TurnDeadlineSweeper` (`game/TurnDeadlineSweeper.java:196-211`) visits only `store.timedMatchIds()`, i.e. entries with `isTimedTurn()` = human turn **and** `turnDeadline != null` (`MatchStore.java:113-114`, `:243-248`).
- `TurnView.timeLimitSeconds` is filled for human turns independently of the stored deadline (`api/MatchView.java:150-163`).
- So "no timer in the tutorial" needs both a null deadline (`deadline()` mode check) and a null `timeLimitSeconds`. The SPA already handles a null countdown (`frontend/src/app/match-table/match-table.html:203-221`).

### Backend: text, i18n and the log

- Card texts are `LocalizedText(pl, en)`. A missing language stops startup (`game/CardCatalogLoader.java:17,22-35`; AGENTS.md hard rule).
- Log sentences are PL/EN literals in `api/MatchLogFormatter.java` (exhaustive switch `format` `:36-78`). STOMP language comes from `api/PlayerLanguages.java:28-39`.
- `Match.withEventAt` (`game/Match.java:54-58`) inserts log entries without changing state.
- A new `MatchEvent` type for hints would extend the sealed interface. The exhaustive switches found are `MatchLogFormatter.format`, `FxTimings.java:56` and `ActionView.java:155`; others were not checked exhaustively.
- The alternative is a hint/step field on `MatchView` computed from mode and state.

### Frontend: entry and match table

- Routes: a single `/match` route that always shows the current match (`frontend/src/app/app.routes.ts:11-20`).
- Lobby nav, in order (`lobby/lobby.html:56-82`):
  - resume (only when `canResume`, from `GET /api/matches/current/active`, `lobby.ts:122-126`);
  - New match (primary `.btn-lg`);
  - Play a friend;
  - Rules.

  An English lobby spec reads the first `<a>` (`context/changes/pvp-stats/research.md:261-264`), so a new link placed after "New match" keeps that spec valid.
- Start hand-off: `new-match.ts:89-111` → `gameService.startMatch` (`game/game.service.ts:33-35`) → `setStartedMatch` → `/match`. The table picks it up once through `takeStartedMatch()` (`game.service.ts:14-23`, `match-table.ts:605-618`). A tutorial start can reuse this hand-off with its own endpoint call.
- Because `/match` and lobby "resume" follow the current match, a tutorial match would show up as the resumable match unless the mode distinguishes it.
- Table (`match-table/match-table.ts`, 2009 lines; template `match-table.html`):
  - zones: opponent board `:107-164`, turn bar with `button.end-turn` `:166-244`, player board `:246-312`, hand `:314-362`;
  - status panels with budget: `status-panel.html:22-25`, pips `:53-62`;
  - the log: `:408-426`;
  - stable class hooks a hint could anchor to: `.end-turn`, `.turn-bar`, `.hand .card`, `.zone.player .board`, `.zone.opponent`, `.status.player .budget`, `.zone-side` (events), `.log`.
- Legality is computed by the backend (`HandCard.playable` / `requiresTarget`, `BoardCharacter.canAttack`, `game/match.ts:156-170,187`). A step machine can read it instead of re-deriving rules, which keeps the SPA thin (AGENTS.md).
- `busy() = pending() || replaying() || fx.playing()` (`match-table.ts:1463-1465`) gates every action; views arriving while busy are queued (`:1494-1520`). Hints that say "do X now" must wait for idle, which today is only visible inside the component.

### Frontend: overlays, notices and the Rules screen

- `app-board-overlay` is a non-modal `role="dialog"` over the main column that focuses its heading (`match-table/board-overlay/board-overlay.ts:14-59`). It is used for the result, events, graveyard and resign confirm. It suits an intro or step card; it can't point at a control.
- `ui/notice` (`ui/notice/notice.ts:15-19`): info uses `role=status`, danger and warning use `role=alert`.
- The Rules screen (`rules/rules.ts`, `rules.html`) reads `GET /api/rules` (`RulesView`, `game/match.ts:48-64`).
  - Its i18n group (`i18n/messages.ts:262-296`) already has turn-step strings parameterized by rule numbers: `turnBudget`, `turnPlay`, `turnAttack`, `turnEnd`.
  - It has a numbered marker pattern measured with `getBoundingClientRect` (`rules/rules.ts:28-61`).
  - The decision "no literal rule numbers in the SPA" applies (`context/archive/2026-11-23-ui-remaining-screens/plan.md:507`).
- Reduced motion is handled per CSS file (e.g. `styles.css:369`, `match-table.css:288`) and in JS (`fx/attack-fx.ts:49`). There is a global focus ring (`styles.css:233`).

### Tests and visual gates

- `match-table.spec.ts` (setup `:282-320`: `pl` stored first, `FakeMatchTransport`, `verify()` in `afterEach`).
- Playwright `e2e/match-board.spec.ts` drives states through `mockMatch(page, match, {answer})` (`e2e/mock-match.ts:12-26`), which can script an answer per STOMP move.
- `e2e/screens.spec.ts` pins the lobby, so a new lobby link changes lobby baselines. Baselines are Linux-only (`npm run e2e:linux`).
- Bundle budget: `anyComponentStyle` warns at 4 kB and fails at 8 kB. `match-table.css` is near 4 kB (`context/changes/pvp-stats/research.md:280`), so hint styles belong in their own component.

## Code References

- `src/main/java/com/example/itcardbrawl/api/MatchController.java:69-85` — `POST /api/matches` start endpoint
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:83-103` — `start`; `:378-381` computer turn on end turn; `:396-405` deadline
- `src/main/java/com/example/itcardbrawl/game/MatchFactory.java:56-97` — shuffle, starter, deal
- `src/main/java/com/example/itcardbrawl/game/GameConfig.java:84-86` — the single `SecureRandom` bean
- `src/main/java/com/example/itcardbrawl/game/ComputerOpponent.java:70-141` — turn loop and move choice
- `src/main/java/com/example/itcardbrawl/game/MatchMode.java` — `COMPUTER`, `PVP`
- `src/main/java/com/example/itcardbrawl/game/MatchStore.java:43,113-114,220-230` — entry, timed turn, one match per player
- `src/main/java/com/example/itcardbrawl/api/MatchView.java:79,157` — mode derivation, `TurnView.timeLimitSeconds`
- `src/main/java/com/example/itcardbrawl/game/Match.java:54-58` — `withEventAt` (log entry without state change)
- `frontend/src/app/lobby/lobby.html:56-82` — lobby nav
- `frontend/src/app/new-match/new-match.ts:89-111`, `game/game.service.ts:14-35` — start hand-off
- `frontend/src/app/match-table/match-table.ts:1463-1520` — `busy()`, move, queued views
- `frontend/src/app/match-table/board-overlay/board-overlay.ts:14-59` — board dialog
- `frontend/src/app/rules/rules.ts:28-61`, `i18n/messages.ts:262-296` — marker pattern, rule strings

## Architecture Insights

- **Rules and opponent live in Java; the SPA stays thin** (AGENTS.md). So the parts a tutorial changes go on the server:
  - the fixed deal;
  - the scripted opponent;
  - "which step are we on", if steps depend on state.

  The SPA renders hints and reads the backend's legality flags.
- **Natural seams:**
  - a tutorial factory that builds a fixed `Match` (as tests already do);
  - a per-match opponent strategy behind `playTurnSteps`;
  - a mode value on `Entry` / `MatchView`;
  - a null deadline.

  Each one touches code that today assumes exactly two modes.
- **One current match per player** is a store-level rule. A tutorial either becomes "the" current match, replacing a computer match and blocked by PvP, or needs its own slot. The first fits the existing rule.
- **Hint text** has two homes: SPA i18n (`messages.ts` + `pl.ts` + `en.ts`) for UI hints, or server PL/EN for log-style lines. The `MoveExplained` → `reason` channel already carries server-written explanations during the opponent's turn.

## Historical Context (from prior changes)

- `context/foundation/prd.md:28-32` — persona: IT worker playing solo vs the computer first. `:36-58` — success: the locked MVP flow, a match ≤ 15 min, a sensible computer. `:76-106` — no FR covers learning the rules. `:128-132` — sign-in required, no saved progress. `:134-140` — Non-Goals don't exclude a tutorial.
- `context/foundation/roadmap.md:12,23,198,202-233` — M-1 done, no open milestone, nothing parked or in the backlog about a tutorial. A tutorial needs a new slice.
- `context/archive/2026-11-21-full-faction-decks-balance/plan-brief.md:32` — the 45 s turn limit was chosen as comfortable for new players. This is the only earlier decision naming new players.
- `context/archive/2026-11-21-sensible-computer-opponent/plan-brief.md:15-32,43` — weighted random, `MoveExplained` captions, no difficulty levels.
- `context/archive/2026-11-23-ui-remaining-screens/plan-brief.md:23-41`, `plan.md:142-154,497-507` — the Rules screen and `/api/rules`, with rule numbers coming only from the server.
- `context/archive/2026-12-03-pvp/plan-brief.md:31,38,42,112`, `plan.md:167-173,533-536` — STOMP for all matches, one active match per user, `MatchMode`, a deadline for any human side.
- `context/archive/2026-12-04-testing-time-driven-endings/plan-brief.md:23,36` — abandonment applies vs the computer too.
- `context/changes/pvp-stats/change.md:12`, `research.md:34-39,96-100` — unmerged. It records only `mode == PVP` results, so a non-PvP tutorial is excluded from stats. Its `players` table would be the first place to store per-player flags.

## Related Research

- `context/archive/2026-11-23-ui-remaining-screens/research.md` — Rules screen and lobby
- `context/archive/2026-11-21-sensible-computer-opponent/research.md` — opponent design
- `context/archive/2026-12-03-pvp/research.md` — match modes and transport
- `context/changes/pvp-stats/research.md` — persistence and lobby links (unmerged)

## Open Questions

Product decisions for `/10x-plan`, none of which the code or history settles:

1. **Script depth:** fully scripted (a fixed deal, the opponent's fixed moves, the player forced through each step) or a fixed deal with a gentle opponent and hints only? A forced step would need the server to restrict legal moves; `MatchEngine.legalMoves` restriction was not inspected.
2. **Mode:** a third `MatchMode` value (e.g. `TUTORIAL`) or a flag on `COMPUTER`? Either way, the `PVP` comparisons at `MatchService.java:140`, `RematchService.java:162` and `MatchView.java:79` need checking.
3. **Timer and abandonment:** off in the tutorial? Off means a null deadline plus a null `timeLimitSeconds`.
4. **Where step logic lives:** server-computed hint/step on `MatchView` (thin SPA) or a client step machine reading legality flags and an exposed idle signal?
5. **Completion:** shown once (localStorage, per browser) or per account (needs storage, e.g. pvp-stats' `players` table)? Is a first-time lobby invite wanted, or only a menu entry?
6. **Faction:** fixed tutorial faction and deck, or the player's choice?
7. **Design:** there is no artboard for hints or coach marks; the visual language is to be designed, with new tokens and a `ui/` component per AGENTS.md.

## Decisions (user, 2026-12-06)

These answer the Open Questions above. Each is followed by what it means for the plan, based on the findings above.

1. **Fully scripted until the player has met every keyword and mechanic, then a normal game.**
   - The scripted part is a fixed deal plus a scripted opponent, with the player guided through each step. Once the script ends, the same match continues with the normal `ComputerOpponent`.
   - The script must cover every ability keyword the Rules screen teaches, which is every `AbilityKeyword` (`GUARD`, `RUSH`, `OVERTIME`, `ON_PLAY_DAMAGE`, `HEAL`; `api/RulesController.java:32-33`). Whether event modifier effects such as `TRAP` count as "keywords" for the script is a planning choice. It must also cover the core mechanics: budget, play a card, attack, events with a duration, end turn and draw. The card ids for the fixed deal must come from `factions.json`, which is loaded and validated at startup.
   - Forcing "the" move needs a server-side restriction of legal moves for the current step. `MatchEngine.legalMoves` restriction is still uninspected and is the first thing to check in planning.
2. **A new `MatchMode.TUTORIAL`.**
   - Check every use of `MatchMode`, including the two `PVP` comparisons (`MatchService.java:140`, `RematchService.java:162`) and the two-mode derivation (`MatchView.java:79`).
   - A tutorial stays out of pvp-stats because that change records only `PVP`.
3. **The timer and abandonment stay on.**
   - The 45 s limit and the 3-timeout abandonment apply in the tutorial too.
   - Planning must define what a timeout does mid-script. Today it ends the turn (`MatchService.java:355-366`), which could skip a scripted step, and three timeouts in a row lose the match. The script must survive an auto-ended turn.
4. **The server decides the step.**
   - The backend tracks the script step and sends it on `MatchView` (e.g. step id, the text key or text, the allowed move or highlighted target). The SPA only renders the talking head and the highlights.
   - This keeps the rules and opponent in Java and the SPA thin, as AGENTS.md requires.
   - If the text is server-side, it needs PL/EN like the rest of the server-written text. If the server sends a step id, the SPA renders it from `messages.ts` / `pl.ts` / `en.ts`. Pick one in planning.
5. **Offered to first-timers, with a way to skip it completely. "Done or skipped" is kept in the browser (localStorage).**
   - A new key next to `itcardbrawl.language`, with the same try/catch pattern (`i18n/language.service.ts:31-48`).
   - A new browser or device offers it again, and the player can skip it again.
   - No backend storage, so no dependency on pvp-stats.
   - Planning must still define the lobby surface: a first-time invite plus skip, and probably a menu entry to replay it later.
6. **Faction: a fixed tutorial faction and the player's choice are both acceptable**, as long as the basic mechanics are taught. A fixed deal per faction (both are playable, `MatchFactory.java:32-39`) or one fixed faction; planning picks the cheaper option that still covers every keyword.
7. **Design: a "talking head" that appears at the edge of the screen** (a character portrait with a speech bubble), not tooltips anchored to controls.
   - This needs a new `ui/` component, role-named tokens in `styles.css`, and probably portrait art under `frontend/src/assets-media/` or `public/media/`.
   - Highlights on the board elements the speech refers to still need stable anchors (see Frontend: entry and match table).
   - Screenshot baselines are needed for the new states.
