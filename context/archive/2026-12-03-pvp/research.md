---
date: 2026-12-03T11:34:28+01:00
researcher: Claude (Opus 5.5)
git_commit: 668844c
branch: main
repository: a-cards (ItCardBrawl)
topic: "PvP: two signed-in players play a match against each other"
tags: [research, pvp, match-store, match-service, match-view, match-table, security, deploy]
status: complete
last_updated: 2026-12-03
last_updated_by: Claude (Opus 5.5)
---

# Research: PvP between two signed-in players

**Date**: 2026-12-03T11:34:28+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: 668844c (working tree: only `.gitignore` modified, no source changes)
**Branch**: main
**Repository**: a-cards (ItCardBrawl)

## Research Question

"lets two logged players should be able to play eachothers": what does the current code assume about a
human-vs-computer match, and what has to change so two signed-in players can play one match against each
other?

## Summary

- **The rules engine already works for two players.** `MatchEngine.apply/legalMoves` take an explicit `side`
  and check only `side == activeSide` (`MatchEngine.java:25-46`).
- **Everything around the engine assumes one human (always `Side.PLAYER`) against an in-process computer
  (always `Side.OPPONENT`).** Five layers:
  1. **Storage and ownership.** `MatchStore` keys entries by *player* (`registrationId:principalName`), with one
     current match per player. Ownership is implied by that key, and `{matchId}` in the path is only a
     staleness check (`MatchStore.java:80`, `MatchController.java:129-132`, `MatchService.java:109-114`).
  2. **Turn flow.** The computer's whole turn runs synchronously inside the human's `end-turn`, `start`,
     `current` or timed-out `move` request, in one CAS update, and comes back as `replay[]` in that response
     (`MatchService.java:62-66, 93-125, 147-155, 164-177`).
  3. **Perspective.** The view, log text, action masking, `canAttack` and timer are built for
     `Side.PLAYER` and use absolute `PLAYER`/`OPPONENT` on the wire (`MatchController.java:126`,
     `MatchView.java:117-123, 147-170, 212-215`, `ActionView.java:169`, `MatchLogFormatter.java:209-211`,
     `FxTimings.java:58`).
  4. **Timer.** There is one deadline (`playerTurnDeadline`) and only for the human's turn. It is checked
     lazily when a request arrives; there are no background jobs (`MatchStore.java:21-37`,
     `MatchService.java:179-193`).
  5. **Delivery.** No server push or polling exists on either side. The SPA moves forward only on its own
     requests (frontend grep, see below; `pom.xml:35-64` has no websocket/messaging dependency).
- **Constraints that help:**
  - The deployment is one JVM behind Caddy on one VPS, so an in-memory match shared by two players stays
    consistent (`deploy/README.md:3`, `deploy/compose.yaml`).
  - The stable identity key (`provider:id`) already exists (`MatchController.java:129-132`).
  - The SPA view types are already viewer-relative (`Side = 'PLAYER' | 'OPPONENT'`), and its UI strings are
    already "opponent/przeciwnik", not "computer" (`frontend/src/app/game/match.ts:14`, `en.ts:31-54`,
    `pl.ts:44-67`).
- **Constraints that limit it:**
  - There is no user persistence or directory, so you cannot invite a player by name unless they are
    online/known in memory (`pom.xml`; `external-login-gate/plan.md:36`).
  - `/api/me` does not expose an id (`MeController.java:16-48`).
  - Every deploy recreates the container and drops matches and sessions (`ci.yml:146-201`,
    `deploy.sh:165`; accepted in `match-setup-table/plan.md:42`).
  - PvP is formally parked as "v2" in the PRD and roadmap (`prd.md:133`, `roadmap.md:211`).

## Detailed Findings

### Backend domain and storage (`src/main/java/com/example/itcardbrawl/game/`)

- **Absolute sides.** `Match(id, turnNumber, activeSide, MatchSide player, MatchSide opponent, …)` with
  `enum Side { PLAYER, OPPONENT }`. Its javadoc says "a player's match against the computer"
  (`Match.java:8-25`). `isPlayerTurn()` means "the human may act and the timer runs" (`Match.java:37-39`).
  `MatchSide` has no owner/user field (`MatchSide.java:9-11`).
- **Creation.** `MatchFactory.create(playerFactionId)` picks the opponent faction as the first other
  playable faction ("Brak drugiej grywalnej frakcji dla komputera", `MatchFactory.java:34-37`). The
  starting side is random (`:42`), and the non-starter gets the bonus card (`:44, 70-77`). For PvP each
  player would need to pick their own faction.
- **Store.**
  - `ConcurrentHashMap<String playerKey, Entry>` (`MatchStore.java:80`). `save` replaces the player's
    previous match (`:83-85`).
  - There is no index by match id and no TTL or eviction ("bez limitu i bez wygaszania",
    `match-setup-table/plan.md:291`).
  - `update` is an optimistic CAS loop on one key, and the change runs outside the lock (`:104-115`). This
    loop is the lost-update fix F3 from `match-setup-table/follow-ups/review-fixes.md:7-8`. For two players
    sharing one match, the shared state must sit under one key (match id) for the same guarantee to hold.
- **Entry.** `Entry(match, playerTurnDeadline, pendingReplay, pendingReplayBaseLogSize,
  pendingMoveBaseLogSize, bonusSeconds)` (`MatchStore.java:36-37`).
  - The timer state is for the human side only.
  - `pendingReplay` is a "show once to the one reader" buffer (`MatchService.java:150-155`).
- **The human side is hard-coded.**
  - Human moves are applied as `Side.PLAYER` (`MatchService.java:119, 167`).
  - `ComputerOpponent` is a bean fixed to `Side.OPPONENT` (`ComputerOpponent.java:44-48`). A second
    constructor takes any side (`:50-55`); the balance simulation uses it.
  - `playTurnSteps` returns one snapshot per computer move and inserts a `MoveExplained` reason before each
    move (`:70-85`).
- **Engine (reusable as-is).**
  - Rules use `actor.opponent()` (`MatchEngine.java:131, 177, 360-386`).
  - End/start turn, draw, and the empty-deck and HP finish paths are side-neutral (`~:402-470, 551`).
  - The `State.player/opponent` fields are a storage mapping only (`:508-518`).
- **Outcome and events.** `MatchResult(Side winner, EndReason)` and every `MatchEvent` carry the absolute
  `Match.Side` (`MatchResult.java:6`, `MatchEvent.java:10-80`).
  - Full `CardInstance` data for both sides' draws is in the domain log (`MatchEvent.java:15`). Hiding is
    done in the view layer only.
  - This is safe for PvP as long as each viewer's view masks the other side.

### Turn timer (backend)

- **Constants.** `TURN_LIMIT` 45 s, `TURN_GRACE` 3 s, `CARD_PLAY_BONUS` 7 s, `TURN_CAP` 90 s,
  `REPLAY_STEP` 700 ms (`MatchRules.java:33-49`).
- **Deadline.** It is set only when `isPlayerTurn()`, as
  `now + FxTimings.replayMs(replay) + TURN_LIMIT + TURN_GRACE` (`MatchService.java:186-193`).
- **Expiry.** On this inspected path, expiry is detected only inside a `move`/`current` request
  (`MatchService.java:99-106, 126-128, 179-182`). This was a deliberate choice: "Termin tury nie wprowadza
  zadań w tle — sprawdzany leniwie przy żądaniu" (`full-faction-decks-balance/plan.md:455`).
- **What PvP adds.**
  - Both sides need a deadline.
  - The *waiting* player's requests (polling) have to be able to end the *active* player's expired turn.
    Otherwise an AFK opponent stalls the match until the AFK client makes a request.

### API and view (`src/main/java/com/example/itcardbrawl/api/`)

- **Endpoints.** All are under `/api`, behind `anyRequest().authenticated()` (`SecurityConfig.java:24-34`;
  `MatchController.java:52-101`):

  | Method | Path | Body | Notes |
  |---|---|---|---|
  | GET | `/api/factions` | — | |
  | POST | `/api/matches` | `{factionId}` | 201 |
  | GET | `/api/matches/current` | — | side effect: lazy timeout + computer turn (`:74-81`); 404 when no match (`:120-122`) |
  | POST | `/api/matches/{matchId}/play` | `{turn, instanceId, target}` | |
  | POST | `/api/matches/{matchId}/attack` | `{turn, attackerId, targetId}` | |
  | POST | `/api/matches/{matchId}/end-turn` | `{turn}` | |

  Stale `matchId`/`turn` becomes a 409 (`MatchController.java:104-107`).
- **The viewer is PLAYER in these places:**
  - `view()` calls `engine.legalMoves(match, Side.PLAYER)` (`MatchController.java:126`).
  - `PlayerView.of` reads `match.player()` with the full hand, and `OpponentView.of` reads
    `match.opponent()` with `handCount` only (`MatchView.java:147-170`).
  - `canAttack` only when `owner == Side.PLAYER`, and the hero target is hard-coded as
    `TargetView("PLAYER", null, Side.OPPONENT)` (`MatchView.java:212-215`).
  - `TurnView` sends a timer only on `isPlayerTurn()` (`MatchView.java:117-123`).
  - Draw `instanceId` is hidden unless `side == PLAYER` (`ActionView.java:65-66, 169-170`).
  - `MatchLogFormatter.mine(side) = side == PLAYER` (`:209-211`), and every sentence branches on it
    (`:36-79, 192-201`).
  - `FxTimings` charges `OPPONENT_DRAW_MS` for `side == OPPONENT` (`FxTimings.java:58`).
- **Absolute sides on the wire.** `TurnView.active`, `ResultView.winner`, `LogEntryView.side`,
  `ActionView.side`, `TargetView.side`, and the request-side `TargetRequest.side → Target.Player(side)`
  (`MatchView.java:117, 311, 320`; `ActionView.java:39`; `MatchController.java:143-157`; `Target.java:9`).
  Because the SPA reads `PLAYER` as "me", the server has to translate sides per viewer in both directions,
  or send the viewer's side.
- **Computer-only content.** `ReplayStepView.reason` comes from `MoveExplained` (`MatchView.java:76-85`).
  `MatchLogFormatter.moveExplained` assumes the event comes from the computer (`:82-84`). These AI reasons
  do not apply to a human opponent.

### Frontend (`frontend/src/app/`)

- **API client.**
  - `game/game.service.ts:25-70` mirrors the endpoints above, with no opponent/mode field on
    `POST /api/matches` (`:29-31`).
  - There is one implicit `GET /current` match per user, and no `:id` route (`app.routes.ts:8-17`).
  - `setStartedMatch/takeStartedMatch` exists "so the table can play back the computer's first turn"
    (`game.service.ts:11-23`).
- **No push or polling.**
  - I grepped every non-spec `.ts` for websocket/EventSource/sse/socket/stomp/poll/`interval(`/`timer(`/
    `setInterval`. The only hits are the local countdown (`match-table.ts:1541`) and the replay
    `setTimeout` (`:1436`).
  - There is no socket library in `package.json` (rxjs only), and `proxy.conf.json` has no `ws: true`.
- **Viewer-relative model.**
  - `Side = 'PLAYER' | 'OPPONENT'` (`match.ts:14`).
  - `OpponentView` has `handCount` only (`:175-187`).
  - `ReplayStep`/`MatchView.replay`/`LogEntry.reason` are documented as computer moves
    (`match.ts:194-202, 339-374`).
  - Neither side has an identity (name/avatar) (`status-panel.html:2-5`).
- **Opponent turn handling.**
  - `show()` plays `replay[]` step by step (`match-table.ts:1398-1442`), then `finishReplay` starts the
    countdown (`:1447-1458`).
  - `opponentTurn = replaying() || turn.active === 'OPPONENT'` dims the player zone (`:255-262`).
  - With an `OPPONENT` turn and no replay running, the table currently shows a dimmed board. There is no
    "waiting" text, no timer and nothing that refreshes it.
- **Timer.**
  - The client-side countdown runs only when `active === 'PLAYER'` and `timeLimitSeconds !== null`. At 0 it
    calls `endTurn()` (`match-table.ts:1518-1567`).
  - The opponent's timer is not rendered (`match-table.html:194-202`).
- **Entry flows.**
  - Lobby: welcome, a link to `/new-match`, logout (`lobby/lobby.html:1-8`).
  - NewMatch: faction radio plus Start (`new-match/new-match.ts:122-149`).
  - A 404 on `/current` goes to `/new-match` (`match-table.ts:1586-1594`). A 404/409 on a move silently
    reloads `/current` (`:1368-1374`).
- **i18n.**
  - There are no "computer/komputer" UI strings, only comments. Existing "opponent" strings can be reused
    (`en.ts:31-54`, `pl.ts:44-67`).
  - New strings are needed for: choosing the mode, invite/join/queue, waiting for the opponent, the
    opponent's name, opponent timed out or left, and the opponent's countdown. Each must be added to
    `messages.ts`, `pl.ts` and `en.ts` (AGENTS.md).
- **User on the client.** `Player = {provider, displayName, avatarUrl}` from `/api/me`, with no id
  (`auth.service.ts:6-25`). It is used only in the lobby.

### Identity, security, infrastructure

- **Identity.**
  - Providers: GitHub and Google (`application.properties:11-14`).
  - The stable key is `registrationId:getName()`: the numeric id for GitHub and `sub` for Google
    (`external-login-gate/research.md:71-72`).
  - Display names are not unique (`MeController.java:22-28`).
- **Sessions and CSRF.** Sessions are in-memory servlet sessions (`SecurityConfig.java:23-39`). CSRF uses
  `csrf(c -> c.spa())` (`:35`), so new mutating endpoints (invite, join, move) need the XSRF header. The
  SPA's existing interceptor path already sends it.
  - A WebSocket/STOMP handshake would need separate CSRF and security wiring, and none exists.
- **Persistence.** None (`pom.xml:35-64`). The PRD says the account is used only for login (`prd.md:127`).
- **Topology.**
  - One `app` container plus `caddy:2.11` (`deploy/compose.yaml`). The Caddyfile is a plain
    `reverse_proxy app:8080` (`deploy/Caddyfile:3-9`).
  - Caddy proxies WebSocket/SSE by default. This is general knowledge, not verified in the repo. On
    `caddy reload` (`ci.yml:201`) it closes long-lived streams by default, so a push channel must survive
    reconnects.
  - Each push to `main` recreates the container (`deploy.sh:165`). Every in-progress match and session is
    lost, which is accepted today (`deploy-pipeline-skeleton/plan.md:35`, `match-setup-table/plan.md:42`).
- **Tests.**
  - `MatchControllerTests` logs in users via `oauth2Login()` with a `sub` attribute and unique names per
    test (`MatchControllerTests.java:106-117`). It already has a two-user test,
    `playersHaveIndependentMatches` (`:414-435`).
  - CSRF in tests: send the XSRF cookie as a header instead of using the `csrf()` post-processor
    (`:119-131`).
  - A `@Primary MutableClock` drives timeouts (`:94-104`).
  - Playwright mocks the API in the browser (`frontend/playwright.config.ts:14-15`), so PvP E2E would
    script the second player in the mock.

## Code References

- `src/main/java/com/example/itcardbrawl/game/Match.java:8-39` - absolute sides, `isPlayerTurn()`
- `src/main/java/com/example/itcardbrawl/game/MatchStore.java:21-37, 80-115` - Entry (human-only deadline, pendingReplay), per-player map, CAS `update`
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:59-71, 93-128, 147-155, 164-193` - start, move, current, endPlayerTurn (computer turn inline), deadline
- `src/main/java/com/example/itcardbrawl/game/MatchFactory.java:30-77` - automatic opponent faction, random starter, bonus card
- `src/main/java/com/example/itcardbrawl/game/ComputerOpponent.java:44-85` - fixed OPPONENT bean, `playTurnSteps`
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:25-46` - side-agnostic `apply`/`legalMoves`
- `src/main/java/com/example/itcardbrawl/api/MatchController.java:52-157` - endpoints, `playerKey`, `view()` with `Side.PLAYER`, TargetRequest mapping
- `src/main/java/com/example/itcardbrawl/api/MatchView.java:76-85, 117-123, 147-170, 212-215` - replay, TurnView timer, Player/OpponentView, canAttack/hero target
- `src/main/java/com/example/itcardbrawl/api/ActionView.java:39, 65-66, 169-170` - absolute side, draw masking
- `src/main/java/com/example/itcardbrawl/api/MatchLogFormatter.java:28-84, 192-211` - "you vs computer" sentences, `mine()`
- `src/main/java/com/example/itcardbrawl/config/SecurityConfig.java:23-39` - authenticated, SPA CSRF, 401 entry point
- `frontend/src/app/game/game.service.ts:11-70` - API client, started-match handoff
- `frontend/src/app/game/match.ts:14, 175-215, 339-374` - viewer-relative types, computer-oriented replay docs
- `frontend/src/app/match-table/match-table.ts:255-267, 1398-1458, 1518-1567, 1586-1594` - opponent-turn state, replay, countdown, 404 handling
- `deploy/compose.yaml`, `deploy/Caddyfile:3-9`, `deploy/deploy.sh:165`, `.github/workflows/ci.yml:146-201` - one instance, plain proxy, recreate on deploy

## Architecture Insights

- **The engine is the reusable core.** A PvP change mostly touches the layers around it:
  - Store: key by match id plus a user→match index and a membership (user→side) map.
  - Service: apply moves as the caller's side, and skip `ComputerOpponent` for PvP matches.
  - View: add a `viewer` parameter.
  - Delivery: a way for the waiting player to see the opponent's moves.
- **Perspective flip.** The cheapest flip that keeps the SPA's `PLAYER = me` contract is to translate
  absolute sides to viewer-relative sides in the view/request mapping (`MatchView`, `ActionView`,
  `MatchLogFormatter`, `TargetRequest`). The alternative is to change the SPA to read a `you: Side` field.
  The first keeps the 3.9k-line `match-table.spec.ts` mostly valid. That is an inference; I did not read
  the spec.
- **Delivery options, given the observed constraints:**
  - **Polling `GET /current`.** It fits the existing lazy-timeout design: a poll can end an expired
    opponent turn, with no new dependency, CSRF change or proxy work.
  - **SSE (webmvc `SseEmitter`) or WebSocket.** These give lower latency, but add reconnect handling across
    `caddy reload`/deploys and, for WebSocket, separate security/CSRF wiring.
  - For a small user base (`shape-notes.md:144`), polling is the lowest-risk first step. That is an
    inference, not a decision.
- **Replay for a human opponent.** Today `replay[]` is computed only for the computer's turn, inside the
  mover's request. For PvP, the waiting client would render the opponent's moves from the log delta since
  the last seen log size. `stepView` already rebuilds views from `log.slice(0, logSize)`
  (`match-table.ts:1612-1625`). The `reason` field would be empty for humans.
- **Concurrency.** Two humans never act in the same turn (`apply` rejects `side != activeSide`). A
  poll-triggered timeout can still race the active player's move, and one CAS key per match covers that.

## Historical Context (from prior changes)

- `context/foundation/prd.md:133`: "Brak PvP z ludźmi i matchmakingu — … PvP to wersja 2". `prd.md:78`
  keeps login as the "fundament pod przyszły progres / PvP". Starting this change goes beyond the v1
  PRD scope, which the roadmap/PRD may need to reflect.
- `context/foundation/roadmap.md:211`: PvP and matchmaking are parked. No milestone or slice exists.
- `context/foundation/shape-notes.md:23, 144, 196`: human PvP was deferred to v2. Scale is "autor i garstka
  znajomych", and scale "matters only with PvP". The long-term aim is "w pełni rozwinięta mechanika PvP".
- `context/foundation/tech-stack.md:17, 24`: `has_realtime: false`, no background jobs in v1.
- `context/archive/2026-11-18-external-login-gate/research.md:71-72`: the identity key is provider + id (not
  login or email). This still holds (`MatchController.java:129-132`).
- `context/archive/2026-11-19-match-setup-table/plan.md:42, 49, 291`: matches are in memory and lost on
  restart, the opponent's hand never leaves the server, there is no eviction. This still holds.
- `context/archive/2026-11-21-full-faction-decks-balance/plan.md:455`: lazy deadline, no background jobs.
  This still holds (`MatchService.java:179-182`).
- `context/archive/2026-11-20-first-full-match/plan.md:40`: PvP explicitly out of scope at the time.
- The auto-memory note "played-card reveal follow-up" says opponent replay steps lacked played card and
  target. `ReplayStepView` now has `actions` and `fxMs` (`MatchView.java:84-85`), so it is partially
  addressed at least. I did not verify whether it is fully addressed.

## Related Research

- `context/archive/2026-11-18-external-login-gate/research.md` - identity key choice
- `context/archive/2026-11-28-event-card-visuals/research.md` - replay/FxTimings deadline math (`:273-277`)

## Open Questions

These are product choices for `/10x-plan`:

1. **Pairing.** Invite link/code to a friend, an open "join next waiting player" queue, or a lobby list of
   online players? There is no user directory, so pairing must use in-memory state or a shareable code.
2. **Coexistence with the computer mode.** Does a user keep one current match total (today's
   `GET /current` contract) or one per mode? Does the computer opponent remain on `POST /api/matches`?
3. **Delivery mechanism.** Polling (fits the lazy timer, no new infra) or SSE/WebSocket (lower latency,
   reconnects across deploys). What latency is acceptable?
4. **Timeout and abandonment.** Does the existing 45 s + bonus turn limit apply to both humans? Should a
   player who disconnects or leaves forfeit after N missed turns, and how is an unjoined invite expired? The
   store has no eviction today.
5. **Identity in the view.** Show the opponent's `displayName`/avatar? `/api/me` exposes no id, and names
   are not unique.
6. **Faction choice.** Each player picks their own faction (today the opponent's faction is automatic,
   `MatchFactory.java:34-37`). Are mirror matches allowed?
7. **Scope housekeeping.** Should the PRD Non-Goals/roadmap be updated to open a PvP milestone before
   planning?
8. **Deploys.** Is losing in-progress PvP matches on every `main` deploy still acceptable when two people
   are affected?
