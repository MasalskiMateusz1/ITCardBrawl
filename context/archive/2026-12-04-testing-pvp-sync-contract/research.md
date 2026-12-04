---
date: 2026-12-04T10:19:56+01:00
researcher: Claude (Opus 5.5)
git_commit: 540d031
branch: ui-remaining-screens
repository: a-cards (ItCardBrawl)
topic: "PvP sync contract: how one move becomes two viewer-relative views, what is already tested, and what a two-session test needs (test-plan Phase 1, risks #1 and #3)"
tags: [research, testing, pvp, stomp, match-updates, match-view, match-service, hidden-information]
status: complete
last_updated: 2026-12-04
last_updated_by: Claude (Opus 5.5)
---

# Research: PvP sync contract (test-plan Phase 1)

**Date**: 2026-12-04T10:19:56+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: 540d031 (local working tree; the cited files are unchanged versus HEAD)
**Branch**: ui-remaining-screens
**Repository**: a-cards (ItCardBrawl)

## Research Question

This research grounds `context/foundation/test-plan.md` §3 Phase 1, "PvP sync contract", which covers risks #1 (desync or freeze) and #3 (hidden-information leak, out-of-turn or cross-match move). It answers the context questions that Risk Response Guidance asks research to settle:

1. How does a move become two viewer-relative views?
2. How do pushes reach each member?
3. How is the mover's answer ordered against the push?
4. Where is the viewer resolved?
5. What may the opponent part of a view contain?
6. How is a move matched to a match and a side?
7. What do today's tests cover, and what would a test with two signed-in STOMP sessions need?

## Summary

- **One move, two pushes.** There is no request/reply. A successful STOMP move ends in `MatchUpdates.moved`, which pushes a `MatchPush` to every human member's `/user/queue/match`.
  - The mover gets their view with the echoed `requestId`.
  - The other member gets `outcome.seenBy(side)` rendered by the same `MatchViewRenderer`, with `requestId = null` (`MatchUpdates.java:46-56, 82-86`).
  - So the mover's "answer" is a push like any other. For these two pushes, the host side (`PLAYER`) is pushed before the guest, whoever moved (EnumMap order, `MatchUpdates.java:47-48`).
- **Viewer and side come only from the principal.**
  - The viewer's `playerKey` (`registrationId:sub`) comes from the STOMP principal (`PlayerAuthenticationToken.java:31-46`).
  - The match is looked up by the player's current-match index, not by the `matchId` in the payload (`MatchService.java:196`, `MatchStore.java:267-278`).
  - The side comes from membership (`MatchService.java:201`). The payload has no side field.
  - Rejection order inside the update lambda (`MatchService.java:204-219`; engine at `MatchEngine.java:29-31`):

    | Order | Check | Result |
    |---|---|---|
    | 1 | Deadline expired | Stores the timeout and pushes it to the other member, then STALE |
    | 2 | Foreign or unknown `matchId` | STALE |
    | 3 | Wrong turn number | STALE |
    | 4 | Not your turn | REJECTED, from the engine |
    | 5 | No current match at all | NOT_FOUND (`MatchMessageController.java:143-145`) |

  - In every inspected rejection path except the deadline branch, the stored entry is unchanged, because the CAS lambda throws before the `replace` (`MatchStore.java:236-259`).
- **The opponent part of a view holds only counts for hidden zones.** `OpponentView` carries `deckCount` and `handCount` and no card or id from the opponent's hand or deck (`MatchView.java:196-210`).
  - The other side's draws have `instanceId = null` (`ActionView.java:170-171`).
  - Instance ids are numbered after the shuffle, so a revealed id gives a deck position, not a card (`MatchFactory.java:62, 74-80`). This is a stated design choice.
- **Coverage today is channel-level and partial.**
  - `PvpMessagingTests` drives the real `clientInboundChannel` → `MatchUpdates` → `StompMatchPublisher` → simple broker with two hand-built principals, but no socket (`PvpMessagingTests.java:67, 72-74, 379-451`).
  - It proves that both players get a push, and that for one move the waiting player's view has none of the mover's hand ids (`:152-184`).
  - It does not prove that board, HP, turn and timer agree between the two views. It does not check deck ids, that state is unchanged after an out-of-turn move, a move with the opponent's instance ids, or a move with the `matchId` of a real PvP match the sender is not in.
- **A real two-socket test is possible but has no infrastructure.**
  - Login is OAuth2-only (`SecurityConfig.java:32-34`). `oauth2Login()` works only as a MockMvc post-processor.
  - No test runs on `RANDOM_PORT`, and the decks are shuffled by `SecureRandom` (`GameConfig.java:23-26`).
  - The archived pvp plan chose channel-level tests on purpose (`archive/2026-12-03-pvp/plan.md:87-88`).

## Detailed Findings

### 1. From a move to two views

- **STOMP is the only move transport.** The REST move endpoints were removed (`MatchMessageController.java:33-36`, plan-brief `:42`).
- **Destinations and payloads.** Each message carries `matchId`, `requestId` and `turn`, except resign, which has no `turn`.

  | Destination | Line | Payload |
  |---|---|---|
  | `/app/match.play` | `MatchMessageController.java:68` | `PlayMessage`, `:172` |
  | `/app/match.attack` | `:80` | `AttackMessage`, `:177` |
  | `/app/match.end-turn` | `:87` | `EndTurnMessage`, `:181` |
  | `/app/match.resign` | `:94` | `ResignMessage`, `:185` |

- **Target sides are relative to the sender.** `TargetRequest.side` is converted to an absolute side at `MatchController.java:126-141`. For `play`, `sideIn(matchId, playerKey)` resolves the side first (`MatchMessageController.java:74`). A non-member falls back to `PLAYER`, and the service rejects the move afterwards.
- **One state, rendered twice.**
  - Handlers return void. After the CAS commits, the controller calls `updates.moved(outcome, playerKey, requestId, language)` (`MatchMessageController.java:133 → 147`).
  - `moved` takes the recipients from a fresh read, `matchService.players(matchId)` (`MatchUpdates.java:47`, `MatchService.java:162-170`), not from `outcome.playerKeys()` as `changed` does (`:62-68`). This is a minor inconsistency.
  - The second view is `outcome.seenBy(side)`, which changes only the viewer. Replay, log bases and bonus are shared (`MatchOutcome.java:40-43`).
  - A push the player did not cause is rendered in that player's remembered language (`MatchUpdates.java:83`, `PlayerLanguages.java:31-48`).
- **Errors go to the sender only,** as `MatchError(requestId, code, message)` on `/user/queue/errors` (`MatchMessageController.java:136-146`, `MatchError.java:10`).

### 2. Push delivery

- `StompMatchPublisher` calls `convertAndSendToUser(playerKey, "/queue/match" | "/queue/errors", …)` (`StompMatchPublisher.java:10-12, 21-28`).
- The user name is the player key, because `PlayerAuthenticationToken implements DestinationUserNameProvider` (`PlayerAuthenticationToken.java:15, 25-28`). The handshake wraps the OAuth token into it (`WebSocketConfig.java:44-53`).
- The broker and endpoint are set up in `WebSocketConfig.java:26-40`:
  - endpoint `/api/ws`, raw WebSocket, no SockJS
  - app prefix `/app`
  - simple broker on `/queue`
  - user prefix `/user`
- Delivery to all sessions of a user is stated in `MatchPublisher.java:3` and follows from Spring's user-destination resolution. No test proves it.

### 3. Ordering and concurrency

- `MatchStore.update` is an optimistic CAS: a retry loop around `ConcurrentHashMap.replace(id, current, next)`, so the lambda may run more than once (`MatchStore.java:236-259`, `MatchService.java:188-190`). There is no per-match lock around moves.
- Pushes run after the commit and outside any lock. A move racing the 500 ms sweeper (`TurnDeadlineSweeper.java:20, 39-48`) can therefore publish its views in either order. Each push renders its own outcome, not a re-read.
- `MatchView` has no version or sequence field (`MatchView.java:40-42`). The only monotonic hints are:
  - `turn.number` (`:151`)
  - the log, capped at 100 visible entries (`:49, 88-96`)

  Within one turn, a client cannot detect an out-of-order view from the view alone. That is risk #2/#5 territory (Phase 2), and the archived F2 fix guards the SPA side (`archive/2026-12-03-pvp/reviews/impl-review.md:50-62`).

### 4. Viewer, side and rejections

- Message security is set in `WebSocketSecurityConfig.java:26-41`:
  - `/app/**` and subscriptions to `/user/queue/**` require authentication.
  - Everything else is denied.
  - CONNECT needs the `X-XSRF-TOKEN` native header (`CsrfChannelInterceptor`).
- **Out of turn.** A waiting player who sends the current turn number gets REJECTED "To nie jest tura tej strony" (`MatchEngine.java:29-31`). Turn numbers are one shared counter (`MatchEngine.java:455`), so a waiting player who sends an older number gets STALE instead.
- **"For the other side."** A message has no side, so the only way to act "as the other side" is to use the opponent's instance ids: attack with their character, or play a card from their hand. The engine looks cards up on the mover's own side. That this path is rejected was not traced line by line, and no test covers it.
- **Another match.** The lookup goes through the sender's current match. Any `matchId` other than that match's id gives STALE "Ruch dotyczy innej partii niż bieżąca" (`MatchService.java:214-216`), including the id of a real PvP match between two other players. The other match is never loaded, so it cannot change.
- **The deadline-branch exception.** If the active player's deadline has passed, a move into the caller's current match stores the automatic end of turn before the `matchId`/turn checks. It then pushes `TurnTimedOut` to the other member and throws STALE (`MatchService.java:204-212, 233-237`). Here "rejected, state unchanged" does not hold. A test must keep the clock inside the deadline, or assert this behaviour on purpose.
- **Docs disagree with the code.** The `MatchMessageController` javadoc says a rejected move gets NOT_FOUND. In code, NOT_FOUND happens only when the player has no current match.

### 5. What a view may contain about the opponent

- `MatchView` has these fields: `player`, `opponent`, `log`, `replay`, `actions`, `rematch` (`MatchView.java:40-42`). The fields that could carry hidden data:

  | Field | What it holds | Source |
  |---|---|---|
  | `PlayerView.hand` | Full cards plus `playable`/`targets`, built from `match.side(viewer)` only | `MatchView.java:177-191, 214-233` |
  | `OpponentView` | Counts for deck and hand. Public zones in full: board, active events, graveyard, last event, faction, HP, budget, profile | `:196-210` |
  | `ReplayStepView` | A `player` and an `opponent`, built by the same per-viewer factories | `:113-126` |
  | `ActionView.Draw` | `instanceId` is null for the other side. `CardBurned` produces no action. `Play` reveals the card that was played | `ActionView.java:170-171, 181` |
  | `LogEntryView.text` | An opponent draw reads "Opponent draws a card". A burned card is named, but it goes to the visible graveyard | `MatchLogFormatter.java:41-48` |

- The domain log holds full `CardInstance` data for both sides' draws. Masking happens only in the view layer (`archive/2026-12-03-pvp/research.md:98-102`). A leak test therefore has to take its expected hidden ids from `MatchStore`/`Match` (the oracle), not from a rendered view.

### 6. Existing test coverage against the Phase 1 proof criteria

| Criterion | Status | Evidence |
|---|---|---|
| (a) Both players get a push without asking | covered, one move | `PvpMessagingTests.java:152-184`; sweep `:206-223`; resign `:315-334` |
| (a) Board, HP, turn and timer agree between the two views | **not covered** | `:152-184` compares only matchId, mode, requestId, handCount and display name; sweep compares only `turn.number` |
| (a) Holds across a sequence of moves | **not covered** | every PvP test sends one move |
| (a) Deadline agreement | **not covered** at the view level | views carry only `timeLimitSeconds`/`bonusSeconds` (`MatchView.java:151-157`); the deadline lives in `Entry.turnDeadline()`; checked only at service level (`MatchServiceTests.java:537-538, 576-577`) |
| (b) No opponent hand ids in a view | covered for the mover's hand after one move | `PvpMessagingTests.java:176-180, 274-276`; renderer level `MatchViewTests.java:612-658` |
| (b) No opponent deck ids or deck order | **not covered for PvP** | key absence checked only against the computer (`MatchControllerTests.java:403-417`, `MatchMessagingTests.java:770-800`) |
| (c) Out of turn rejected | covered (code only) | `PvpMessagingTests.java:191-195` checks no state and does not check that the other player got nothing |
| (c) Using the opponent's instance ids | **not covered** | `MatchMessagingTests.java:253-265` uses a nonexistent id against the computer |
| (c) Another real PvP match's `matchId` | **not covered** | random UUID against the computer only (`MatchMessagingTests.java:736-743`; `MatchServiceTests.java:89-98` checks state) |

Two existing tests mock the push and do not count toward (a): `InviteControllerTests.java:75-104` and `MatchMessagingTests.java:620-643`.

### 7. Building blocks and obstacles for a two-session test

**Already present**
- **Channel-level client.** A STOMP client is copied into each messaging class:
  - CONNECT with a raw `DefaultCsrfToken` in the session attributes and `X-XSRF-TOKEN`
  - a manual `SessionConnectedEvent`
  - an outbound-channel capture, filtered by sessionId and destination
  - a poll loop

  See `PvpMessagingTests.java:101-125, 379-451`. There is no shared test-support package. The only shared helpers are `game/MutableClock.java` and `RandomPlayer.java`.
- **PvP match creation.** Three ways:
  - through the service: `matchService.startPvp(Human(host), …, Human(guest), …)` (`PvpMessagingTests.java:147`)
  - over REST: invite plus join (`InviteControllerTests.java:143-170, 281-339`)
  - straight into the store: `store.save(Entry.of(...PVP...))` (`MatchServiceTests.java:511-518`)
- **Clock.** Each class has its own `@TestConfiguration @Primary MutableClock`. The sweep is turned off by `itcardbrawl.deadline-sweep.enabled=false` (`src/test/resources/config/application.properties:9`), and tests call `sweeper.sweep()` by hand.
- **Determinism.** Spring tests do not control the shuffle (`GameConfig.java:23-26`). They pick a move from `engine.legalMoves` or set the state with `store.update(...)` (`PvpMessagingTests.java:156-158, 228-243`). A `@Primary RandomGenerator` test bean is a possible hook. Not checked: whether it would interfere with `InviteService`'s own `SecureRandom` (`InviteService.java:34`).

**Obstacles for a real socket (RANDOM_PORT + `WebSocketStompClient`)**
- **Authentication.** OAuth2-only, and `/api/ws` requires an authenticated session. A test needs a session holding an `OAuth2AuthenticationToken`, for example:
  - a test-only filter or endpoint under `/api/**` that saves the token through `HttpSessionSecurityContextRepository` (`BackendRoutesTests` requires the `/api/**` prefix)
  - a fake OAuth provider; WireMock is not in the pom
- **CSRF.** CONNECT needs the token that the handshake stored in the session. Not verified: how the token is created when there is no XSRF cookie on the handshake. There is no explicit `CsrfTokenHandshakeInterceptor` registration in `src/main/java`, so it must come from Spring Security's WebSocket support.
- **Origin.** Default same-origin is in effect; `setAllowedOrigins` is not called. A Java client that sends no Origin should pass. Not verified.
- **Classpath.** `WebSocketStompClient` comes with spring-messaging. Not verified: that a JSR-356 client implementation (tomcat-embed-websocket) is on the test classpath.
- **Cost.** One extra Spring context per test class that has its own `@TestConfiguration`. No awaitility; the existing tests use their own poll loop.

**Upcoming conflict: pvp-stats**
- The pvp-stats research plans a recording hook right after the CAS in `MatchStore.update`. A synchronous listener that throws would skip the `updates.moved` push (`changes/pvp-stats/research.md:104-106`).
- It also plans to give every `@SpringBootTest` class a datasource, possibly Testcontainers (`:151-172`).

  New sync tests would catch the first issue and be affected by the second.

## Code References

- `src/main/java/com/example/itcardbrawl/api/MatchMessageController.java:68-185` - STOMP handlers, error mapping, message records
- `src/main/java/com/example/itcardbrawl/api/MatchUpdates.java:46-86` - `moved` / `changed` / `publish`: per-member render and push
- `src/main/java/com/example/itcardbrawl/api/StompMatchPublisher.java:21-28` - `convertAndSendToUser` to `/queue/match` and `/queue/errors`
- `src/main/java/com/example/itcardbrawl/api/MatchView.java:40-42, 151-157, 177-233` - view fields, TurnView, PlayerView/OpponentView
- `src/main/java/com/example/itcardbrawl/api/ActionView.java:170-181` - draw masking, burned card
- `src/main/java/com/example/itcardbrawl/game/MatchService.java:187-238` - `move`: membership, deadline, matchId/turn checks
- `src/main/java/com/example/itcardbrawl/game/MatchStore.java:236-278` - CAS update, `updateByPlayer`
- `src/main/java/com/example/itcardbrawl/game/MatchEngine.java:29-31` - not-your-turn check
- `src/main/java/com/example/itcardbrawl/game/MatchFactory.java:57-82` - shuffle-then-number instance ids
- `src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java:18-53`, `WebSocketSecurityConfig.java:26-41`, `PlayerAuthenticationToken.java:15-46` - transport, message security, player key
- `src/test/java/com/example/itcardbrawl/api/PvpMessagingTests.java:67-451` - existing channel-level two-player harness and tests
- `src/test/java/com/example/itcardbrawl/api/MatchMessagingTests.java:330-496, 722-800` - client helper, CSRF cookie trick, computer-match rejections

## Architecture Insights

- The engine keeps absolute sides (`PLAYER` = host, `OPPONENT` = guest). Every boundary translates using an explicit `viewer` side (`archive/2026-12-03-pvp/plan.md:186-213`). A forgotten hard-coded `PLAYER` was the named Phase 1 risk of the pvp change (plan-brief `:93`). A cross-view agreement test should therefore compare each view after mapping it to absolute sides: my `player` must equal the other side's `opponent` for HP, board, budget and counts, and `turn.active` must be mirrored.
- Hidden information is enforced only in the renderer. The domain and log hold everything. The right oracle for "no leak" is the stored `Match` (both hands and decks), with each view searched for any of the other side's hidden instance ids.
- The store and the push are separate steps: CAS commit, then publish. A sync test over the real broker catches a missed or skipped push, including one caused by a future store hook such as pvp-stats.

## Historical Context (from prior changes)

- `context/archive/2026-12-03-pvp/plan.md:126-132` - per-recipient render, never broadcast one view; only the mover's push echoes `requestId`. Supported by current code (`MatchUpdates.java:46-56`).
- `context/archive/2026-12-03-pvp/plan.md:87-88, 331-338` - channel-level messaging tests, no port. Still accurate.
- `context/archive/2026-12-03-pvp/plan.md:313, 336` - staleness via `turn` and `matchId`, no version field. Supported.
- `context/archive/2026-12-03-pvp/plan.md:612` - B moving on A's turn gives `REJECTED`. Supported only when B sends the current turn number; otherwise STALE.
- `context/archive/2026-12-03-pvp/plan.md:946-947, 976` - manual checks 4.8 (reconnect/resync), 4.9 (`wss://` behind Caddy) and 6.11 (two real accounts in production) are unchecked. `reviews/impl-review.md:24` claims all were done. These are contradictory records; the gap belongs to Phase 2 (#5) and production, not Phase 1.
- `context/archive/2026-12-03-pvp/reviews/impl-review.md:50-62, 92-104` - F2 (stale snapshot rollback, SPA) and F5 (rematch pushes in order through one worker) were fixed. F2's timing window was not measured.
- `context/archive/2026-12-03-pvp/research.md:281-282` - prior invariant "the opponent's hand never leaves the server". Holds for hand and deck in `OpponentView` today.
- Not found in any prior document: an invariant or test about the opponent's deck contents or order in PvP, or a test of a move with another real PvP match's `matchId`.

## Related Research

- `context/archive/2026-12-03-pvp/research.md` - original PvP research (masking, sides, concurrency)
- `context/changes/pvp-stats/research.md` - store hook and datasource changes that will touch the same tests

## Open Questions

1. **Layer choice for the plan.** Options:
   - (A) Extend the channel-level harness (`PvpMessagingTests` style). It has the real broker and real `MatchUpdates`, is cheap, and the infrastructure exists. It skips the handshake and the socket.
   - (B) Real `RANDOM_PORT` + two `WebSocketStompClient`s. This matches the test-plan's "real STOMP channel with two signed-in sessions" literally. It needs a test-only session-login seam and handling for CSRF, Origin and the classpath.

   The test plan's anti-pattern is "mocking the push mechanism away", and (A) does not mock it. This is a cost/signal decision for `/10x-plan`.
2. **Deterministic decks.** Override `RandomGenerator` in the test context, or drive moves from `engine.legalMoves` / `store.update` as today?
3. **"Every move".** A fixed scripted sequence, or a random-legal-move walk (e.g. `RandomPlayer`) that checks agreement after each push until the match ends?
4. **Deadline agreement.** Views carry no absolute deadline. Assert `timeLimitSeconds`/`bonusSeconds` equality plus the store's `turnDeadline()`, or add a field? Adding a field is a product change and out of scope for a test phase unless decided.
5. **Unverified mechanics** (only matter for option B): the CSRF handshake token without a cookie, Origin with a Java client, tomcat-embed-websocket on the test classpath.
6. **Rejection of the opponent's instance ids.** The engine's lookup was not traced line by line. A test would settle it.
7. **Push-order race.** Move versus sweeper is possible by design (no lock across publish). Is it in Phase 1's scope or left to Phase 2/3?
