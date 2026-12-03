# PvP between two signed-in players — Implementation Plan

## Overview

Let a signed-in player invite a friend with a short code or link. The two of them play one match against
each other: each sees it from their own side, each picks their own faction, and each sees the other's moves
live. To get there, every match (computer and PvP) moves to one STOMP-over-WebSocket transport. Moves go up
as STOMP messages and per-viewer views come down as pushes. The REST move endpoints are removed. On top of
that we add invites, a server-side turn timer, a resign move, forfeit after 3 timed-out turns in a row, and
the opponent's name and avatar.

## Current State Analysis

From `context/changes/pvp/research.md`, plus two gap investigations run during planning:

- **The engine is side-agnostic.** `MatchEngine.apply/legalMoves(match, side, …)` reject only
  `side != activeSide` (`game/MatchEngine.java:25-46`).
- **The layers around the engine assume one human (`Side.PLAYER`) against an in-process computer
  (`Side.OPPONENT`):**
  - **Store.** Keyed by player (`game/MatchStore.java:80`), with one current match per player and a CAS
    `update` on that key (`:104-115`). The human-only `playerTurnDeadline` and the one-shot `pendingReplay`
    live in `Entry` (`:36-37`).
  - **Service.** Applies human moves as `Side.PLAYER` (`game/MatchService.java:119, 167`). It runs the
    computer turn inside the human's request (`:62-66, 93-125, 147-155, 164-177`). The deadline is checked
    only when a request arrives, and only for `isPlayerTurn()` (`:179-193`).
  - **View.** Built for `Side.PLAYER` (`api/MatchController.java:126`; `api/MatchView.java:117-123,
    147-170, 212-215`; `api/ActionView.java:169`; `api/MatchLogFormatter.java:209-211`;
    `game/FxTimings.java:58`). Sides on the wire are absolute (`MatchController.java:143-157`).
- **Transport today:**
  - REST: `POST /api/matches`, `GET /api/matches/current`, and `POST /api/matches/{id}/play|attack|end-turn`
    (`MatchController.java:52-101`).
  - No WebSocket or messaging dependency (`pom.xml:35-64`), and no push or polling in the SPA.
- **SPA:**
  - All moves go through one choke point, `move()` (`frontend/src/app/match-table/match-table.ts:1345-1382`).
  - `show()` already applies any `MatchView` whenever it arrives (`:1396-1442`).
  - The spec mocks HTTP by URL: about 84 `expectOne` calls across about 129 tests
    (`match-table.spec.ts:282-308`).
  - `authGuard` redirects to `/sign-in` without a return URL (`auth.guard.ts:7-20`).
- **Identity:** `registrationId:getName()` is the player key (`MatchController.java:129-132`).
  `MeController.java:16-48` derives `displayName`/`avatarUrl`. There is no DB.
- **Deploy:** one JVM behind Caddy (`deploy/compose.yaml`, `deploy/Caddyfile:3-9`). Every push to `main`
  recreates the container, which loses matches and sessions (accepted in `match-setup-table/plan.md:42`).
- **Product docs:** PvP is a v2 Non-Goal (`context/foundation/prd.md:133`) and parked in the roadmap
  (`context/foundation/roadmap.md:211`).

## Desired End State

- **Invite flow.**
  - From the lobby a player chooses "Play a friend", picks a faction and gets a 6-character code plus a
    `/join/<code>` link. They wait on a screen that has a Cancel button.
  - A friend opens the link (signing in first if needed, without losing the code), picks a faction and
    joins.
  - Both land on the match table. Each sees their own hand, the other's hand count, name and avatar, and
    whose turn it is, with a countdown for both sides. Each sees the other's moves animate within about a
    second.
- **End of match.** A match ends by HP, empty deck, **resign** (button, either side, any time), or
  **abandonment** (3 of a player's own turns in a row ended by timeout). Expired turns end on the server
  even if the inactive player's tab is closed.
- **Computer mode** works as before, but its moves and views travel over STOMP. The REST move endpoints are
  gone. `POST /api/matches` (start) and `GET /api/matches/current` (initial load and resync) remain.
- **Reconnect.** After a dropped socket (Caddy reload, network), the SPA reconnects with backoff and
  resyncs. A container restart still ends matches.
- **Docs.** The PRD and roadmap describe PvP as in scope.
- **Verification:** `./mvnw -B verify`, `ng test`, `npm run build` and `npm run e2e` are green, and the
  manual two-browser checks in Phases 4–6 pass.

### Key Discoveries:

- `show()`/`setMatch()` are already push-friendly. Coupling to request/response is limited to `move()`'s
  `pending`/`rects`/status-code switch and to `loadMatch()` (`match-table.ts:1340-1382, 1584-1604`).
- **CSRF on CONNECT.** `@EnableWebSocketSecurity` requires a CSRF token on CONNECT, and its default
  `XorCsrfChannelInterceptor` expects a *masked* token. The SPA's `XSRF-TOKEN` cookie is raw
  (`csrf(c -> c.spa())`, `SecurityConfig.java:35`). Declaring a bean named `csrfChannelInterceptor` of type
  `CsrfChannelInterceptor` switches to a raw comparison.
  (Spring Security `WebSocketMessageBrokerSecurityConfiguration`; docs `servlet/integrations/websocket`.)
- **User destinations.** They resolve by `Principal.getName()`, which is the provider id only. A handshake
  principal implementing `DestinationUserNameProvider` (returning `registrationId:name`) keeps the existing
  player key. It must remain an `Authentication`, or `SecurityContextChannelInterceptor` treats the user as
  anonymous.
- **Route test gap.** `BackendRoutesTests.java:21-36` checks only `RequestMappingHandlerMapping`. The STOMP
  endpoint lives in the `stompWebSocketHandlerMapping` bean and must be added to the `/api/**` check
  (lessons.md rule).
- **Turn timer.** Deadlines stay as data in the store entry. A fixed-delay sweep against the injected
  `Clock` keeps tests deterministic: disable the trigger, advance `MutableClock`, call `sweep()`. A
  per-match `TaskScheduler.schedule` would ignore `MutableClock`. `@EnableWebSocketMessageBroker`
  registers its own `messageBrokerTaskScheduler`, so do not inject `TaskScheduler` by type.
- **Testing.** Channel-level STOMP tests (inject `clientInboundChannel`, capture `clientOutboundChannel`)
  run the real security, CSRF and `@MessageMapping` path without a server port. Playwright 1.65.1 has
  `page.routeWebSocket` for mocking STOMP frames.

## What We're NOT Doing

- No match or user persistence. A restart or deploy still ends all matches, PvP included (decision 12).
- No public matchmaking queue, list of online players or friends list. Pairing is by invite code only
  (decision 1).
- No forfeit on socket disconnect. A dropped socket only triggers reconnect; abandonment counts timed-out
  turns (decision 7).
- No SockJS fallback. Raw WebSocket only.
- No spectators, chat, ranking or match history. (A rematch from the result screen was added later as Phase 7.)
- No ban on mirror matches (decision 10).
- `POST /api/matches` (start a computer match) and `GET /api/matches/current` stay on REST. Decision 13
  removes only the move endpoints.
- No horizontal scaling: the simple in-memory broker assumes one instance.

## Implementation Approach

Work from the inside out, so each phase ships green and computer mode never breaks:

1. Make the backend viewer-relative and store matches by match id, still serving REST.
2. Add the STOMP backend alongside REST.
3. Move the SPA onto a `MatchTransport` seam (HTTP-backed) and rewrite the spec onto a fake transport, with
   no change in behaviour.
4. Switch computer mode to a STOMP transport and remove the REST move endpoints.
5. Add the PvP domain and API on top of the shared transport.
6. Add the PvP UI and E2E tests.

Absolute `Match.Side` stays inside the domain. Every boundary (view out, target in, log text, action
masking) translates by an explicit `viewer` side, so the SPA's "`PLAYER` = me" contract
(`frontend/src/app/game/match.ts:14`) holds for both players.

## Critical Implementation Details

- **Ordering.** Phase 3 must land before Phase 4. The table spec is migrated onto a fake transport while
  HTTP still backs it, so the STOMP switch changes only the transport implementation and not about 84 spec
  expectations at once.
- **Pending state over STOMP.** Every SEND carries a client `requestId`. The server's push or error to the
  mover echoes it. The SPA clears `pending` and replays the captured pre-send `rects` only on the matching
  `requestId`, and resyncs via `GET /current` after a 10 s timeout. A push without a `requestId`, or with
  someone else's, is an opponent or sweeper update. It is queued behind any running replay or FX instead of
  cancelling it (`show()` cancels playback today, `match-table.ts:1397-1399`).
- **Hidden information.** Each push is rendered per recipient (`viewer` side). Never broadcast one
  serialized view to both members, or the mover's hand leaks.

## Phase 1: Docs and viewer-relative backend

### Overview

Un-park PvP in the foundation docs. Re-key the store by match id with explicit membership, and render every
view, log line, action and timer for an explicit viewer side. Computer mode stays on REST and behaves as it
does today.

### Changes Required:

#### 1. Foundation docs

**File**: `context/foundation/prd.md`, `context/foundation/roadmap.md`

**Intent**: Remove PvP from Non-Goals and describe the invite-code PvP scope, so later reviews don't flag
drift. Move the parked roadmap item into a slice with `Change ID: pvp`.

**Contract**:
- `prd.md` §Non-Goals (`:133`): replace the "Brak PvP" bullet with the remaining exclusions (no
  matchmaking queue, no persistence), and add a functional requirement for invite-code PvP (Polish, like
  the rest of the PRD).
- `roadmap.md:211`: move the parked line into a slice block with `- **Change ID:** pvp` and
  `- **Status:** planning`, plus an "At a glance" row. Bump `updated:`.

#### 2. Match membership and store

**File**: `src/main/java/com/example/itcardbrawl/game/MatchStore.java`, new
`game/Participant.java`, new `game/MatchMode.java`

**Intent**: A match can belong to two humans, so the store is keyed by match id with a player→match index.
Each side records who controls it.

**Contract**:
- `MatchMode { COMPUTER, PVP }`.
- `Participant` (sealed): `Human(String playerKey, String displayName, String avatarUrl)` or `Computer`.
- `Entry` gains:
  - `mode`
  - `Map<Side, Participant> sides`
  - `turnDeadline`, which replaces `playerTurnDeadline` and applies to whichever side is active when that
    side is human
  - `consecutiveTimeouts` per side
- The store keeps `ConcurrentHashMap<String matchId, Entry>` plus `ConcurrentHashMap<String playerKey,
  String matchId>`:
  - `save` registers both humans.
  - `findByPlayer(playerKey)`, `find(matchId)` and `update(matchId, UnaryOperator<Entry>)` keep the
    existing CAS-retry semantics (`:95-115`) on the match-id key.
- `pendingReplay` becomes per-viewer (`Map<Side, …>`), because each human reads its own "show once".

#### 3. Service: act as the caller's side

**File**: `src/main/java/com/example/itcardbrawl/game/MatchService.java`

**Intent**: Resolve the caller's side from membership, apply moves as that side, and run `ComputerOpponent`
only when the next active side is `Participant.Computer`.

**Contract**:
- Public methods take `playerKey`, resolve `(matchId, side)` via the index, and return a `MatchOutcome`
  that carries the side.
- The hard-coded `Side.PLAYER` at `:119, 167` becomes the resolved side.
- `Match.isPlayerTurn()` usages for the timer become "the active side is human" (`Entry` helper).
- The deadline formula (`:186-193`) is unchanged and is computed for the active human side.

#### 4. Viewer-relative view, log and actions

**File**: `api/MatchView.java`, `api/ActionView.java`, `api/MatchLogFormatter.java`, `game/FxTimings.java`,
`api/MatchController.java`

**Intent**: Render everything from an explicit `viewer` side and map sides on the wire to relative values,
so the SPA contract (`PLAYER` = viewer) holds for either member.

**Contract**:
- `MatchView.of(…, Side viewer)` (and `ActionView.fromLog`, `MatchLogFormatter.format`,
  `FxTimings.replayMs`) take `viewer`.
- `PlayerView` reads `match.side(viewer)` and `OpponentView` reads `match.side(viewer.opponent())`.
- `canAttack`, the hero target, the draw-id masking and `mine()` compare against `viewer`.
- All outbound `Side` values pass through `relative(side, viewer)`, and the inbound
  `TargetRequest.side` through `absolute(side, viewer)`.
- `TurnView` sends `timeLimitSeconds`/`bonusSeconds` when the active side is human, so a PvP viewer also
  gets the opponent's countdown. The SPA continues to show only its own until Phase 6.
- `MatchController.view()` passes the resolved side to `legalMoves` instead of `Side.PLAYER` (`:126`).

### Success Criteria:

#### Automated Verification:

- Backend suite passes: `./mvnw -B verify`
- New `MatchViewTests` case: rendering one match for `viewer = OPPONENT` shows that side's hand as
  `player`, masks the other side's draws, and maps `turn.active`/`winner` relatively
- New `MatchStoreTests` cases: one match is reachable from two player keys, and CAS update by match id
  retries on conflict
- `prd.md` no longer lists PvP under Non-Goals, and `roadmap.md` has an item with `Change ID: pvp`

#### Manual Verification:

- A computer match played end to end in the browser behaves exactly as before (replay, timer, result)

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful before proceeding to the next
phase.

---

## Phase 2: STOMP backend

### Overview

Add a secured STOMP endpoint under `/api`, message handlers for moves, and a publisher that pushes
per-viewer views. The REST move endpoints stay in place during this phase.

### Changes Required:

#### 1. Dependencies

**File**: `pom.xml`

**Intent**: Add WebSocket/STOMP and Spring Security message authorization.

**Contract**:
- Add `spring-boot-starter-websocket` and `org.springframework.security:spring-security-messaging`
  (BOM-managed versions).
- Add `spring-boot-starter-websocket-test` (test scope) if channel tests need it.
- Confirm with `./mvnw dependency:tree` that messaging was not already transitive.

#### 2. Broker and endpoint

**File**: new `src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java`, new
`config/PlayerAuthenticationToken.java`

**Intent**: Raw WebSocket STOMP endpoint at `/api/ws`, using the simple in-memory broker. User destinations
are keyed by the existing player key.

**Contract**:
- `@EnableWebSocketMessageBroker` with:
  - endpoint `/api/ws` (no SockJS, same-origin default)
  - app prefix `/app`
  - simple broker `/queue`
  - user prefix `/user`
- A `DefaultHandshakeHandler.determineUser` override returns `PlayerAuthenticationToken extends
  OAuth2AuthenticationToken implements DestinationUserNameProvider`, with `getDestinationUserName()` =
  `registrationId + ":" + getName()`.
- Extract the player-key derivation into one static helper shared with `MatchController.playerKey()`
  (`:129-132`).

#### 3. Message security

**File**: new `src/main/java/com/example/itcardbrawl/config/WebSocketSecurityConfig.java`

**Intent**: Authenticated-only messaging, no raw broker access, and CSRF on CONNECT checked against the raw
SPA cookie token.

**Contract**:
- `@EnableWebSocketSecurity`.
- `AuthorizationManager<Message<?>>`:
  - `nullDestMatcher().authenticated()`
  - `simpDestMatchers("/app/**").authenticated()`
  - `simpSubscribeDestMatchers("/user/queue/**").authenticated()`
  - `simpTypeMatchers(MESSAGE, SUBSCRIBE).denyAll()`
  - `anyMessage().denyAll()`
- A `@Bean("csrfChannelInterceptor") ChannelInterceptor` returning `new CsrfChannelInterceptor()`. The bean
  name is load-bearing: it replaces the masked-token default.
- No change to the HTTP `SecurityConfig`. `/api/ws` is already `authenticated()`, and the handshake is a GET.

#### 4. Message handlers and publisher

**File**: new `api/MatchMessageController.java`, new `api/MatchPublisher.java` (interface) with a
`SimpMessagingTemplate` implementation

**Intent**: Moves arrive as STOMP SENDs and results go out as per-recipient pushes. Errors go to the sender
only.

**Contract**:
- `@MessageMapping("/match.play" | "/match.attack" | "/match.end-turn")`: payloads are the existing request
  records plus `matchId` and `requestId`.
- `MatchPublisher`:
  - `publish(String playerKey, MatchPush push)` sends to `/user/{playerKey}/queue/match`.
  - `error(String playerKey, MatchError error)` sends to `/user/{playerKey}/queue/errors`.
- Records:
  - `MatchPush(String requestId /* nullable */, MatchView view)`
  - `MatchError(String requestId, String code /* STALE | REJECTED | NOT_FOUND */, String message)`
- Exception mapping mirrors the REST 409/400/404 handlers (`MatchController.java:104-122`).
- After any state change, the service-facing coordinator publishes to every human member, each with their
  own `MatchView`. Only the mover's push carries the `requestId`.

#### 5. Route rule coverage

**File**: `src/test/java/com/example/itcardbrawl/web/BackendRoutesTests.java`

**Intent**: Keep the `/api/**` rule enforced for WebSocket endpoints too.

**Contract**: The test also iterates the `stompWebSocketHandlerMapping` (`SimpleUrlHandlerMapping`) URL map
and asserts that each path is not an SPA route (`SpaForwardController::isSpaRoute`).

### Success Criteria:

#### Automated Verification:

- Backend suite passes: `./mvnw -B verify`
- New channel-level `MatchMessagingTests` (inject `clientInboundChannel`, capture `clientOutboundChannel`):
  - CONNECT without the `X-XSRF-TOKEN` native header is rejected, and with the raw token it is accepted
  - SEND `/app/match.end-turn` as user A yields a push on `/user/<A-key>/queue/match` carrying the same
    `requestId`
  - SUBSCRIBE to `/queue/anything` (non-user) is denied
  - a stale `turn` yields `MatchError{code=STALE}` to the sender only
- `MockMvc` test: unauthenticated `GET /api/ws` returns 401
- `BackendRoutesTests` covers the STOMP handshake mapping and passes

#### Manual Verification:

- None (the SPA does not use STOMP yet)

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful before proceeding to the next
phase.

---

## Phase 3: SPA transport seam

### Overview

Introduce `MatchTransport` and move the match table and its spec onto it. HTTP still backs it, and nothing
changes for the user.

### Changes Required:

#### 1. Transport abstraction

**File**: new `frontend/src/app/game/match-transport.ts`, `frontend/src/app/game/game.service.ts`

**Intent**: Give the table one stream of views and one way to send moves, independent of transport.

**Contract**:
- Abstract `MatchTransport` (DI token):
  - `views: Observable<MatchPush>`, where `MatchPush = { requestId: string | null; view: MatchView }`
  - `errors: Observable<MatchError>`
  - `send(move: MatchMoveRequest): string`, which returns the `requestId`
  - `resync(): void`, which does `GET /current` and emits on `views`
- `HttpMatchTransport` implements it by calling the existing POSTs and emitting the response as
  `{requestId, view}`. HTTP 409/400/404 become `MatchError` codes `STALE`/`REJECTED`/`NOT_FOUND`.
- Add matching `MatchPush`/`MatchError`/`MatchMoveRequest` types in `game/match.ts`.

#### 2. Match table consumes the stream

**File**: `frontend/src/app/match-table/match-table.ts`

**Intent**: Replace request/response coupling in `move()` and the 409 branch with `requestId` correlation,
and queue unsolicited views instead of cutting playback.

**Contract**:
- `move()` captures `rects`, calls `transport.send`, and stores `{requestId, rects}` as pending.
- The views subscription:
  - on a matching `requestId`: clear pending, then `show(view, rects)`
  - otherwise: enqueue and drain when `!busy()`
- `errors`:
  - `STALE`/`NOT_FOUND` → `resync()` (today's `loadMatch()` path)
  - `REJECTED` → `'moveRejected'`
  - transport failure → `'moveFailed'`
- A pending entry older than 10 s triggers `resync()` and clears `pending`.
- The `endTurnWhenIdle` and countdown logic (`:1518-1575`) is unchanged.

#### 3. Spec migration

**File**: `frontend/src/app/match-table/match-table.spec.ts`, new
`frontend/src/app/game/fake-match-transport.ts` (test helper), new `game/http-match-transport.spec.ts`

**Intent**: Decouple about 84 URL expectations from HTTP so the Phase 4 switch doesn't touch them.

**Contract**:
- `FakeMatchTransport` records `send` calls and lets tests `emit(view, requestId?)` / `fail(code)`.
- `renderFixture` and each `expectOne(...).flush(...)` become `fake.expectSend(kind)` + `fake.reply(view)`.
- The HTTP mapping is covered once in `http-match-transport.spec.ts`, with `httpTesting.verify()` in
  `afterEach` (AGENTS.md).

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- E2E passes: `cd frontend && npm run e2e`
- `match-table.spec.ts` contains no `/api/matches` URL expectations: `grep -c "api/matches" src/app/match-table/match-table.spec.ts` returns 0
- New spec: an unsolicited view arriving during a replay is shown after the replay finishes, not cutting it

#### Manual Verification:

- A computer match in the browser behaves exactly as before, including a 409 resync (end turn after the
  timer expires)

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful before proceeding to the next
phase.

---

## Phase 4: Computer mode on STOMP

### Overview

Add the STOMP transport with reconnect, make it the only `MatchTransport`, and remove the REST move
endpoints.

### Changes Required:

#### 1. STOMP transport

**File**: `frontend/package.json`, new `frontend/src/app/game/stomp-match-transport.ts`

**Intent**: Implement `MatchTransport` over `@stomp/stompjs`. Reconnect with backoff and resync after every
reconnect.

**Contract**:
- Dependency `@stomp/stompjs`.
- `brokerURL` is derived from `location` (`wss://host/api/ws`, `ws://` on http).
- `connectHeaders: {'X-XSRF-TOKEN': <XSRF-TOKEN cookie>}`. The `XSRF-TOKEN` cookie must exist first: connect
  after the first `/api` call (the `authGuard`'s `/api/me`).
- Subscribe to `/user/queue/match` and `/user/queue/errors`. `send` publishes to `/app/match.*` with a
  `crypto.randomUUID()` `requestId`.
- Reconnect delay 1 s → 10 s max. After each successful (re)connect, call `resync()`.
- Connect lazily on the first table use, and disconnect on logout.

#### 2. Wiring and dev proxy

**File**: `frontend/src/app/app.config.ts`, `frontend/proxy.conf.json`

**Intent**: Provide the STOMP implementation app-wide, and let the dev server proxy the WebSocket upgrade.

**Contract**:
- `{ provide: MatchTransport, useClass: StompMatchTransport }`.
- Add a `"/api/ws"` proxy entry with `"ws": true`, placed before `"/api"`.

#### 3. Remove REST move endpoints

**File**: `api/MatchController.java`, `frontend/src/app/game/game.service.ts`, delete
`frontend/src/app/game/http-match-transport*.ts`

**Intent**: Decision 13: one move transport.

**Contract**:
- Delete `POST /api/matches/{id}/play|attack|end-turn` and their request-handling code.
- Keep `POST /api/matches` and `GET /api/matches/current`.
- Move the REST move tests in `MatchControllerTests` to channel-level tests in `MatchMessagingTests`,
  covering the same behaviour: stale 409 → `STALE`, illegal → `REJECTED`, timeout auto-end, replay content.

### Success Criteria:

#### Automated Verification:

- Backend suite passes: `./mvnw -B verify`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- E2E passes with the WebSocket mocked via `page.routeWebSocket` in `e2e/mock-match.ts`: `cd frontend && npm run e2e`
- New `stomp-match-transport.spec.ts`: sends CSRF header on CONNECT, resyncs after reconnect, and maps error frames to `MatchError`
- `grep -rn "end-turn\|/play\|/attack" src/main/java/com/example/itcardbrawl/api/MatchController.java` finds no move endpoints

#### Manual Verification:

- With `./mvnw spring-boot:run` + `npm start`, a full computer match is played over the socket (DevTools
  WS frames visible), with the replay and timer as before
- Restarting only the dev proxy (or killing the socket in DevTools) reconnects and resyncs without a page
  reload
- After deploying to production, the `wss://` handshake succeeds behind Caddy (Origin check passes with
  `forward-headers-strategy=framework`)

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful before proceeding to the next
phase.

---

## Phase 5: PvP backend

### Overview

Add invites, two-human matches, the server-side timer sweep, forfeit after 3 timed-out turns, resign, and
opponent identity.

### Changes Required:

#### 1. Invites

**File**: new `game/InviteService.java`, new `game/Invite.java`, new `api/InviteController.java`

**Intent**: A host creates a single-use code with their faction. A different signed-in player joins with
their own faction, which creates the PvP match. Unused codes expire after 15 minutes or can be cancelled.

**Contract**:
- Codes: 6 characters from an unambiguous alphabet (no `0/O/1/I`), `SecureRandom`, unique among live
  invites, at most one live invite per host (a second `POST` returns the existing live invite with 200).
  Stored in memory.
- REST:
  - `POST /api/invites {factionId}` → 201 `{code, expiresAt}`
  - `GET /api/invites/current` → the host's live invite or 404
  - `GET /api/invites/{code}` → `{hostName, hostAvatarUrl, hostFactionId, expiresAt}` or 404
  - `POST /api/invites/{code}/join {factionId}` → 201 `MatchView` for the joiner. The host gets a
    `MatchPush` (no `requestId`).
  - `DELETE /api/invites/{code}` (host only) → 204
- Errors:
  - joining your own code → 400
  - expired or unknown code → 404
  - joiner or host already in an in-progress PvP match → 409
- An existing *computer* match for either player is replaced, which matches today's `POST /api/matches`
  semantics (decision 2, one active match).
- Starting a computer match while in an in-progress PvP match → 409.

#### 2. Two-human match creation

**File**: `game/MatchFactory.java`

**Intent**: Build a match from two chosen factions. Today the opponent faction is picked automatically
(`:34-37`).

**Contract**:
- `create(String sideAFactionId, String sideBFactionId)`. The same faction is allowed.
- The random starter and second-player bonus card (`:42-44, 70-77`) are unchanged.
- The host is `Side.PLAYER` and the joiner is `Side.OPPONENT`. These are absolute sides only; views are
  viewer-relative from Phase 1.
- The computer path calls it with the automatic opponent faction.

#### 3. Resign and abandonment

**File**: `game/MatchResult.java`, `game/MatchEngine.java`, `game/MatchService.java`,
`api/MatchMessageController.java`, `api/MatchLogFormatter.java`

**Intent**: End a match on explicit resign (either side, any turn, both modes) or after 3 consecutive own
turns of one side ended by timeout.

**Contract**:
- `EndReason` gains `RESIGNED` and `ABANDONED`.
- `MatchEngine.resign(match, side)` finishes with `side.opponent()` as winner, independent of `activeSide`.
- New `@MessageMapping("/match.resign")`.
- `Entry.consecutiveTimeouts[side]` increments when that side's turn is ended by the deadline, and resets
  to 0 when that side ends its turn itself. Reaching 3 → finish `ABANDONED`.
- Log and result sentences for both reasons, in `pl` and `en` (LocalizedText pattern in
  `MatchLogFormatter`).

#### 4. Deadline sweeper

**File**: new `game/TurnDeadlineSweeper.java`, `ItcardbrawlApplication.java` (or a config class),
`src/test/resources/application.properties`

**Intent**: End expired human turns and expire invites without waiting for a request, then publish to both
members.

**Contract**:
- `@Scheduled(fixedDelay = 500)` `sweep()` reads `clock.instant()`. For every entry whose active side is
  human and whose `turnDeadline` has passed, it applies end-turn through `MatchStore.update(matchId, …)`
  (same path as the lazy check, which stays as a fallback). It then expires invites past 15 minutes.
- Enable with `@EnableScheduling`, gated by `@ConditionalOnProperty("itcardbrawl.deadline-sweep.enabled",
  matchIfMissing = true)`. Set it `false` in the test properties; tests call `sweep()` directly after
  `MutableClock.advance`.
- Do not inject `TaskScheduler` by type, because the broker registers its own scheduler.
- Computer matches are included: an expired human turn is followed by the computer turn and a push.

#### 5. Opponent identity in the view

**File**: `api/MatchView.java`, new `api/PlayerProfile.java`, `api/MeController.java`

**Intent**: Show the opponent's name and avatar in PvP. Computer matches keep faction-only.

**Contract**:
- Move `MeController`'s displayName/avatar derivation (`:16-48`) into `PlayerProfile.from(OAuth2AuthenticationToken)`,
  and store it in `Participant.Human` at invite create and join.
- `MatchView` gains `mode` and `OpponentView.profile` (`{displayName, avatarUrl}` or `null` for the computer).

### Success Criteria:

#### Automated Verification:

- Backend suite passes: `./mvnw -B verify`
- New `InviteControllerTests` (MockMvc, XSRF cookie→header pattern from `MatchControllerTests.java:119-131`):
  - create, get and join produce one match visible to both keys via `GET /current`, each with its own hand
  - joining your own code → 400
  - expired after `MutableClock` advances 15 minutes and `sweep()` → 404
  - cancel → 404 on join
  - second invite replaces nothing and returns the existing live invite
- New `MatchMessagingTests` PvP cases:
  - A's move pushes to both A (with `requestId`) and B (without), and B's view never contains A's hand
    instance ids
  - B sending a move on A's turn → `REJECTED`
- New sweeper tests:
  - expired PvP turn → ended and pushed to both
  - 3 consecutive timeouts of one side → `ABANDONED` with the other side as winner
  - a manual end-turn resets the counter
- New resign tests: resign on the opponent's turn → `RESIGNED`, winner is the other side, both modes

#### Manual Verification:

- None beyond the automated checks (no UI yet)

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful before proceeding to the next
phase.

---

## Phase 6: PvP SPA and E2E

### Overview

The lobby entry, invite/wait and join screens, join links that survive sign-in, opponent identity and
countdown on the table, the Resign button, the strings, and E2E tests.

### Changes Required:

#### 1. Routes and screens

**File**: `frontend/src/app/app.routes.ts`, new `frontend/src/app/play-friend/` (`play-friend.ts/.html/.css/.spec.ts`), new `frontend/src/app/join-match/` (`join-match.ts/.html/.css/.spec.ts`), `frontend/src/app/lobby/lobby.html`, new `frontend/src/app/game/invite.service.ts`

**Intent**: The host picks a faction, gets a code and link, waits and can cancel. The joiner sees the host,
picks a faction and joins. Both land on `/match`.

**Contract**:
- Routes (all behind `authGuard`):
  - `play-friend`: create, wait and cancel. It restores via `GET /api/invites/current` on reload.
  - `join/:code`
- The faction picker is reused from `new-match`. If it is inline markup, extract a small presentational
  component.
- While waiting, the host subscribes through `MatchTransport.views`. The first push for a new match id
  navigates to `/match`.
- Expiry or cancel returns to the lobby with a message.
- The lobby gets a "Play a friend" link next to the existing new-match link (`lobby.html:8`).

#### 2. Return URL through sign-in

**File**: `frontend/src/app/auth.guard.ts`, `frontend/src/app/sign-in/sign-in.ts`

**Intent**: A `/join/<code>` link opened while signed out survives the OAuth round trip.

**Contract**:
- On 401 the guard stores the attempted URL in `sessionStorage` (key `RETURN_URL_STORAGE_KEY`), accepting
  only same-app relative paths beginning with `/`.
- After sign-in, the first guarded navigation to `''` consumes it and redirects there.

#### 3. Match table additions

**File**: `frontend/src/app/match-table/match-table.ts/.html`, `match-table/status-panel/*`,
`frontend/src/app/game/match.ts`

**Intent**: Show the human opponent's identity and countdown, and offer resign in both modes.

**Contract**:
- Add `MatchView.mode` and `OpponentView.profile` types.
- The status panel shows `profile.displayName` and the avatar when present.
- `app-turn-timer` also renders on the opponent's turn when `timeLimitSeconds` is non-null, styled as the
  opponent's countdown.
- The Resign button (`transport.send({kind:'resign'})`) has a confirm step.
- Result overlay texts for `RESIGNED`/`ABANDONED`.
- On the opponent's turn in PvP, show `waitingForOpponent` instead of `opponentMoving` with a reason.

#### 4. i18n

**File**: `frontend/src/app/i18n/messages.ts`, `pl.ts`, `en.ts`

**Intent**: Every new string goes in both languages (AGENTS.md hard rule).

**Contract**: The new keys cover:
- the lobby link
- create/wait/cancel/expired/copied-link screens
- the join screen (host name, faction pick, errors: own code, expired, busy in PvP)
- waiting for the opponent, the opponent's countdown, resign and its confirm
- results for you/opponent resigned or abandoned

#### 5. E2E

**File**: `frontend/e2e/mock-match.ts`, new `frontend/e2e/pvp.spec.ts`

**Intent**: Browser-level coverage of the PvP flows, with the WebSocket mocked.

**Contract**:
- Extend the mock with `page.routeWebSocket('**/api/ws', …)` that answers CONNECTED and lets the test
  push MESSAGE frames.
- Scenarios:
  - host creates an invite and sees the code, then the mocked push of a new match navigates to the table
  - the join page shows the host name and joins
  - an opponent-turn push animates and then shows "your turn"
  - Resign → result overlay
- Use `page.clock` with the STOMP heartbeat disabled in the mock (`heart-beat:0,0`).

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- E2E passes, including `pvp.spec.ts`: `cd frontend && npm run e2e`
- Backend suite still passes: `./mvnw -B verify`
- New specs:
  - `play-friend.spec.ts` (create, cancel, restore on reload)
  - `join-match.spec.ts` (own-code and expired errors)
  - `auth.guard` return-URL spec (rejects absolute and protocol-relative URLs)
- i18n specs assert Polish via `LANGUAGE_STORAGE_KEY` per AGENTS.md

#### Manual Verification:

- Two browsers (normal + private window, different GitHub/Google accounts) on the local dev server:
  - create → join → play a full match
  - each sees only their own hand
  - opponent moves animate within about 1 s
  - the countdown is shown on both sides
- Closing the *active* player's tab: their turn ends at the deadline and the other
  player is notified; 3 such turns → the other player wins by abandonment
- Opening a `/join/<code>` link while signed out → sign-in → lands on the join screen with the code
- Resign from either side ends the match for both, with the correct result text in pl and en
- After a production deploy, a PvP match works between two real accounts over `wss://`

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful before proceeding to the next
phase.

---

## Phase 7: Rematch

### Overview

Added after manual testing of Phases 1–6. The result screen offers **Rematch** in both modes. In a computer
match it starts a new computer match with a newly chosen faction. In PvP, one player picks a faction and offers a
rematch; the other player sees the offer live on their own result screen, picks a faction and accepts, and the
new PvP match starts for both. Leaving, cancelling or letting the offer expire cancels it, and the other player
is told why.

### Changes Required:

#### 1. Rematch offers (backend)

**File**: new `game/RematchService.java` (or an extension of `InviteService`), `api/` controller and view
changes, `game/TurnDeadlineSweeper.java`

**Intent**: A PvP rematch is an offer bound to the finished match and its other member: no code, no link.

**Contract**:
- One live offer per finished PvP match, held in memory, keyed by the finished match id. It stores the
  requester key, the requester's faction and `expiresAt` (15 minutes, the invite TTL).
- REST, all under `/api/matches/{id}/rematch` and member-only (404 for others):
  - `POST {factionId}`: create the offer → 201. If the *other* member already has a live offer for this match,
    this counts as accepting it instead (both pressed at once).
  - `POST /accept {factionId}`: the other member accepts → 201 `MatchView` of the new PvP match. The requester
    gets a push of the new match (no `requestId`). The requester keeps `Side.PLAYER`, as an invite host does.
  - `DELETE`: either member cancels (the requester withdraws, or the other member declines/leaves) → 204.
- Errors:
  - the match is not `FINISHED` or not PvP → 409
  - either player already in another in-progress PvP match → 409
  - accepting your own offer or a non-existent/expired offer → 404
- The offer state reaches both members through their finished match's view, so a reload restores it. Add
  `MatchView.rematch`: `null`, or `{state: OFFERED | CANCELLED | EXPIRED, byMe: boolean, factionId,
  reason: LEFT | WITHDRAWN | EXPIRED | null}`. Each change is pushed to both members through `MatchUpdates`
  (viewer-relative, no `requestId`).
- The offer is cancelled with reason `LEFT` when its other member starts or joins any other match (a computer
  match, an invite, another rematch).
- The sweeper expires offers past `expiresAt` and pushes `EXPIRED` to both members.
- Computer mode needs no backend change: the SPA's rematch calls the existing `POST /api/matches`.

#### 2. Result screen (SPA)

**File**: `frontend/src/app/match-table/` (result overlay; extract a `rematch` component if the logic outgrows
the template), `game/` service for the rematch calls, `ui/faction-picker`, i18n files

**Intent**: Offer, wait for, accept and cancel a rematch without leaving the table.

**Contract**:
- **Computer match:** the overlay shows **Rewanż** and **Wróć do lobby**. "Zagraj ponownie" is replaced, because
  Rewanż does the same thing without leaving the table. Rewanż opens the faction picker inside the overlay,
  then `POST /api/matches` and shows the new match.
- **PvP, nobody has offered:** the overlay shows **Rewanż** and **Wróć do lobby**.
  - Rewanż → faction picker → `POST …/rematch` → "Czekamy na przeciwnika…" with a **Anuluj** button.
- **PvP, the opponent has offered:** the overlay shows "<name> chce rewanżu" with the opponent's faction, the
  faction picker and **Przyjmij**.
- **Leaving:** "Wróć do lobby" sends `DELETE …/rematch` (best effort) before navigating, whenever an offer is
  live.
- **When the offer ends:** the other member's overlay shows the reason, then returns to plain Rewanż / Wróć do
  lobby:
  - `LEFT`: "Przeciwnik wrócił do lobby — rewanż anulowany"
  - `WITHDRAWN`: "Przeciwnik anulował rewanż"
  - `EXPIRED`: "Propozycja rewanżu wygasła"
- **New match:** when the push of the new PvP match arrives, the table shows it like any new match. The previous
  result overlay disappears, and the hand and turn start fresh.
- Every string goes in `messages.ts`, `pl.ts` and `en.ts`.

### Success Criteria:

#### Automated Verification:

- Backend suite passes: `./mvnw -B verify`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`
- E2E passes, including a rematch scenario: `cd frontend && npm run e2e`
- New backend tests:
  - offer → accept creates one new PvP match visible to both
  - simultaneous offers merge
  - DELETE by either side pushes the right reason to the other
  - expiry via `sweep()`
  - starting another match cancels with `LEFT`
  - non-members get 404, and an in-progress match gets 409
- New SPA specs: computer rematch, PvP offer/wait/cancel, incoming offer/accept, and each cancel reason shown
  (pl via `LANGUAGE_STORAGE_KEY`)

#### Manual Verification:

- Computer match: Rewanż → pick a faction → a new match starts on the table
- Two browsers: A offers, B sees it live, picks a faction, accepts → both are in the new match
- A offers, B clicks Wróć do lobby → A sees the "returned to lobby" message
- A offers then cancels → B's offer disappears with a message

**Implementation Note**: After completing this phase and all automated verification passes, pause here for
manual confirmation from the human that the manual testing was successful.

---

## Testing Strategy

### Unit Tests:

- `MatchViewTests` and `MatchLogFormatterTests`: per-viewer rendering and relative sides for both viewers,
  and new end reasons in pl/en
- `MatchStoreTests`: two-key membership, CAS by match id, per-viewer pending replay
- `MatchEngineTests`: `resign` independent of the active side
- Sweeper: deterministic via `MutableClock` + direct `sweep()` (trigger disabled in tests)
- SPA: `FakeMatchTransport`-driven table spec; `stomp-match-transport.spec.ts` with a mocked `Client`

### Integration Tests:

- `MatchMessagingTests` (channel-level STOMP): CSRF on CONNECT, user-destination delivery by player key,
  per-recipient pushes without hidden-info leaks, error codes
- `InviteControllerTests` (MockMvc): full invite lifecycle with two users (the
  `playersHaveIndependentMatches` pattern, `MatchControllerTests.java:414-435`)
- `BackendRoutesTests`: STOMP endpoint under `/api`

### Manual Testing Steps:

1. Two browsers with different accounts: invite, join, play, and resign from each side once.
2. Leave the active player idle for three turns, and confirm the abandonment result for both players.
3. Kill the socket in DevTools mid-match, and confirm the reconnect and resync without a page reload.
4. Open a join link while signed out, and confirm the code survives sign-in.

## Performance Considerations

- The sweep runs every 500 ms over in-memory entries, which is trivial for "author and a handful of
  friends" (`shape-notes.md:144`).
- Pushes are one small JSON view per member per move.
- The simple broker is single-instance by design (see What We're NOT Doing).

## Migration Notes

- No data to migrate. All state is in memory, and a deploy clears it.
- In-flight computer matches at the Phase 4 deploy are lost, as with any deploy.
- Old SPA bundles that still call the removed REST move endpoints get a 404 → `NOT_FOUND` → resync, which
  also fails until reload. The SPA and backend ship in one image, so a page reload fixes it.

## References

- Related research: `context/changes/pvp/research.md`
- Lessons: `context/foundation/lessons.md` (all backend endpoints under `/api`, decoded-path rule)
- Store CAS pattern: `src/main/java/com/example/itcardbrawl/game/MatchStore.java:95-115`
- Two-user MockMvc pattern: `src/test/java/com/example/itcardbrawl/api/MatchControllerTests.java:106-131, 414-435`
- Spring Security WebSocket: https://docs.spring.io/spring-security/reference/servlet/integrations/websocket.html
- Spring STOMP testing: https://docs.spring.io/spring-framework/reference/web/websocket/stomp/testing.html
- `DestinationUserNameProvider`: https://docs.spring.io/spring-framework/docs/current/javadoc-api/org/springframework/messaging/simp/user/DestinationUserNameProvider.html

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Docs and viewer-relative backend

#### Automated

- [x] 1.1 Backend suite passes: `./mvnw -B verify`
- [x] 1.2 New `MatchViewTests` case: rendering one match for `viewer = OPPONENT` shows that side's hand as `player`, masks the other side's draws, and maps `turn.active`/`winner` relatively
- [x] 1.3 New `MatchStoreTests` cases: one match is reachable from two player keys, and CAS update by match id retries on conflict
- [x] 1.4 `prd.md` no longer lists PvP under Non-Goals, and `roadmap.md` has an item with `Change ID: pvp`

#### Manual

- [x] 1.5 A computer match played end to end in the browser behaves exactly as before (replay, timer, result)

### Phase 2: STOMP backend

#### Automated

- [x] 2.1 Backend suite passes: `./mvnw -B verify`
- [x] 2.2 New channel-level `MatchMessagingTests`: CONNECT CSRF, user-destination push with `requestId`, non-user SUBSCRIBE denied, stale `turn` → `MatchError{code=STALE}` to the sender only
- [x] 2.3 `MockMvc` test: unauthenticated `GET /api/ws` returns 401
- [x] 2.4 `BackendRoutesTests` covers the STOMP handshake mapping and passes

### Phase 3: SPA transport seam

#### Automated

- [x] 3.1 Frontend tests pass: `cd frontend && npx ng test --watch=false`
- [x] 3.2 Production build passes: `cd frontend && npm run build`
- [x] 3.3 E2E passes: `cd frontend && npm run e2e`
- [x] 3.4 `match-table.spec.ts` contains no `/api/matches` URL expectations
- [x] 3.5 New spec: an unsolicited view arriving during a replay is shown after the replay finishes, not cutting it

#### Manual

- [x] 3.6 A computer match in the browser behaves exactly as before, including a 409 resync (end turn after the timer expires)

### Phase 4: Computer mode on STOMP

#### Automated

- [x] 4.1 Backend suite passes: `./mvnw -B verify`
- [x] 4.2 Frontend tests pass: `cd frontend && npx ng test --watch=false`
- [x] 4.3 Production build passes: `cd frontend && npm run build`
- [x] 4.4 E2E passes with the WebSocket mocked via `page.routeWebSocket`: `cd frontend && npm run e2e`
- [x] 4.5 New `stomp-match-transport.spec.ts`: CSRF header on CONNECT, resync after reconnect, error frames → `MatchError`
- [x] 4.6 No REST move endpoints remain in `MatchController.java`

#### Manual

- [x] 4.7 Full computer match over the socket locally, with the replay and timer as before
- [x] 4.8 Killing the socket reconnects and resyncs without a page reload
- [x] 4.9 After deploying to production, the `wss://` handshake succeeds behind Caddy

### Phase 5: PvP backend

#### Automated

- [x] 5.1 Backend suite passes: `./mvnw -B verify`
- [x] 5.2 New `InviteControllerTests`: create/join/own-code/expiry/cancel/one-live-invite lifecycle
- [x] 5.3 New `MatchMessagingTests` PvP cases: pushes to both members without hidden-info leaks; off-turn move → `REJECTED`
- [x] 5.4 New sweeper tests: expired PvP turn pushed to both; 3 consecutive timeouts → `ABANDONED`; manual end-turn resets the counter
- [x] 5.5 New resign tests: resign on the opponent's turn → `RESIGNED` in both modes

### Phase 6: PvP SPA and E2E

#### Automated

- [x] 6.1 Frontend tests pass: `cd frontend && npx ng test --watch=false`
- [x] 6.2 Production build passes: `cd frontend && npm run build`
- [x] 6.3 E2E passes, including `pvp.spec.ts`: `cd frontend && npm run e2e`
- [x] 6.4 Backend suite still passes: `./mvnw -B verify`
- [x] 6.5 New specs: `play-friend.spec.ts`, `join-match.spec.ts`, `auth.guard` return-URL spec
- [x] 6.6 i18n specs assert Polish via `LANGUAGE_STORAGE_KEY` per AGENTS.md

#### Manual

- [x] 6.7 Two browsers with different accounts: create → join → full match, own hands only, opponent moves within about 1 s, countdown on both sides
- [x] 6.8 Idle active player: turn ends at the deadline and the other player is notified; 3 such turns → abandonment win
- [x] 6.9 A `/join/<code>` link opened while signed out survives sign-in
- [x] 6.10 Resign from either side ends the match for both with correct pl/en result text
- [x] 6.11 After a production deploy, a PvP match works between two real accounts over `wss://`

### Phase 7: Rematch

#### Automated

- [x] 7.1 Backend suite passes: `./mvnw -B verify`
- [x] 7.2 Frontend tests pass: `cd frontend && npx ng test --watch=false`
- [x] 7.3 Production build passes: `cd frontend && npm run build`
- [x] 7.4 E2E passes, including a rematch scenario: `cd frontend && npm run e2e`
- [x] 7.5 New backend rematch tests: offer/accept, simultaneous offers, cancel reasons, expiry, `LEFT` on another match, 404/409
- [x] 7.6 New SPA specs: computer rematch, PvP offer/wait/cancel, incoming offer/accept, cancel reasons in pl

#### Manual

- [x] 7.7 Computer match: Rewanż → pick a faction → a new match on the table
- [x] 7.8 Two browsers: A offers, B sees it live, accepts with a faction → both in the new match
- [x] 7.9 A offers, B returns to the lobby → A sees the "returned to lobby" message
- [x] 7.10 A offers then cancels → B's offer disappears with a message
