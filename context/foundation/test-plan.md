# Test Plan

> Phased test rollout for this project. Strategy is frozen at the top
> (§1–§5); cookbook patterns at the bottom (§6) fill in as phases ship.
> Read before writing any new test.
>
> Refresh: re-run `/10x-test-plan --refresh` when stale (see §8).
>
> Last updated: 2026-12-06

## 1. Strategy

Tests follow three non-negotiable principles for this project:

1. **Cost × signal.** The cheapest test that gives a real signal for the
   risk wins. Do not promote to e2e because e2e "feels safer." Do not put a
   vision model on top of a deterministic visual diff that already catches
   the regression.
2. **User concerns are first-class evidence.** Risks anchored in "the
   team is worried about X, and the failure would surface somewhere in
   <area>" carry the same weight as PRD lines or hot-spot data.
3. **Risks are scenarios, not code locations.** This plan documents *what
   could fail* and *why we believe it's likely*, drawn from documents,
   interview, and codebase *signal* (churn, structure, test base). It does
   NOT claim to know which line owns the failure. That knowledge is
   produced by `/10x-research` during each rollout phase. If the plan and
   research disagree about where the failure lives, research is the
   ground truth.

Hot-spot scope used for likelihood weighting: `src/main/java`, `frontend/src/app`, `deploy/`, `Dockerfile` (96 commits in the 30 days to 2026-12-04; tests, e2e baselines, card art and `context/` excluded).

## 2. Risk Map

The top failure scenarios this project must protect against, ordered by
risk = impact × likelihood. Risks are failure scenarios in user / business
terms, not test names. The Source column cites the *evidence that surfaced
this risk*, never a specific file as "where the failure lives" (that is
research's job, see §1 principle #3).

| # | Risk (failure scenario) | Impact | Likelihood | Source (evidence — not anchor) |
|---|---|---|---|---|
| 1 | PvP desync or freeze: a move by one player does not reach the other, or the turn never hands back, so the two players see a different board, HP or turn, or one waits forever | High | High | interview Q1 (top fear, preventive: not yet seen in prod, Q2); PRD FR-009 (opponent's moves live, both turn timers); hot-spot dirs `src/main/java/.../game/` (208 file-changes/30d), `frontend/src/app/match-table/` (197) |
| 2 | Match-table playback or queueing breaks: a view arriving during a replay or FX is lost, applied out of order, or leaves the table stuck busy (no usable turn) | High | High | interview Q3 (changed without confidence); hot-spot dir `frontend/src/app/match-table/` (197 file-changes/30d, the most-changed area of the SPA) |
| 3 | Hidden information leaks, or a player acts outside their turn or match (abuse): one player's view exposes the opponent's hand or deck order, or a move sent out of turn or for another match changes the state | High | Medium | PRD FR-009 ("tylko swoją rękę"), Access Control, NFR (account data); archive `2026-12-03-pvp` Phase 1 (viewer-relative views); hot-spot dir `src/main/java/.../api/` (83) |
| 4 | Time-driven endings go wrong: the turn deadline, abandonment after 3 consecutive timeouts, or resign makes the wrong side lose, or does not end the match for both players | High | Medium | PRD FR-009 (abandonment rule, resign); archive `2026-12-03-pvp` Phase 5; hot-spot dir `src/main/java/.../game/` (208) |
| 5 | Reconnect leaves a stale or stuck board: after the socket drops, the table does not resync to the server state without a page reload | Medium | Medium | interview Q1 (freeze); archive `2026-12-03-pvp` manual check 4.8 (reconnect + resync) never verified |
| 6 | A rules change silently breaks some cards: HP clamping, budget growth, draw/burn on a full hand, empty-deck loss or an event effect stops holding for cards the examples do not cover | High | Medium | PRD §Business Logic; archive `2026-11-21-full-faction-decks-balance`, `2026-11-20-event-cards`; hot-spot dir `src/main/java/.../game/` (208) |
| 7 | A player sees, edits or plays someone else's deck, or starts a match with a deck that breaks the rules | High | Medium | change `deck-builder` (the first persistent, user-owned resource: decks in PostgreSQL, picked by id on every match start); PRD FR for own decks |

High-impact × low-likelihood scenarios that are deliberately not in this map: all in-memory matches ending on deploy or restart (PRD Non-Goals accepts it).

### Risk Response Guidance

| Risk | What would prove protection | Must challenge | Context `/10x-research` must ground | Likely cheapest layer | Anti-pattern to avoid |
|---|---|---|---|---|---|
| #1 | After every move, both players' views agree on board, HP, turn and deadline (each from its own side), and the waiting player receives the push without asking | "The mover's answer is correct, so the other side is correct too" | How a move becomes two viewer-relative views; how pushes reach each member (user destinations, sessions); ordering between the answer and the push | Backend integration over the real STOMP channel with two signed-in sessions | Asserting only the mover's response; mocking the push mechanism away |
| #2 | Every view that arrives during a playback or FX is shown after it, in arrival order, exactly once, and the table always returns to a usable state | "A green playback test means queued views are handled" | What makes the table busy; which views queue vs. apply at once; how a resync drops queued views; timer and animation durations | SPA component spec with a fake transport and fake timers, asserting what the player sees | Asserting internal signals or call counts instead of rendered state |
| #3 | One player's view never contains the opponent's hand cards or deck order; a move out of turn, for the other side or another match is rejected and the state is unchanged | "Signed in means it is your match and your turn" | Where the viewer is resolved from the session; what the opponent part of a view may contain; how a move is matched to a match and a side | Backend integration (two players, one match) | Expected values copied from the view renderer itself (oracle problem) |
| #4 | At the deadline the turn ends for both; on the 3rd consecutive timeout the right side loses and both are told why; resign works on either turn and ends it for both | "A green service-level abandonment test means both players are told why" (that real time has to pass is already refuted: game time is an injected clock) | The time source and deadline sweep; the timeout counter and its reset; how endings are pushed to both members | Backend with a controllable clock: counter and deadline rules at service level, "both told why" over the two-session STOMP channel | Wall-clock waits or sleeps; checking only one side's notification |
| #5 | After a dropped socket the table resyncs to the server state with no reload, and a stale answer cannot overwrite the newer view | "The mocked socket in e2e proves reconnect works" | The reconnect trigger, resync request and its cancellation; what happens to a move in flight when the connection drops | SPA transport spec (reconnect + resync); one e2e socket-drop scenario | Mocking the resync itself |
| #6 | Each PRD rule holds for every card in the catalog, not just the hand-picked example cards | "The existing game tests already cover the rules" | Where the catalog is loaded for tests; which rules are enforced centrally vs. per card; existing game test fixtures | Parametrized backend tests over the whole catalog | Expected values computed with the engine's own helpers |
| #7 | A second player gets 404 for the first player's deck on every read, write and match start (vs computer, invite, join, rematch) and never sees it in their list; a deck that breaks the rules is refused on save (400) and on every match start (409), and the match deals exactly the chosen deck's cards | "The SPA only shows the player's own decks, so the API is safe"; "a deck valid when saved stays valid" | Where the player key comes from (session, never the request body); how a deck id is resolved and checked on each match-start path; what happens when the catalog changes under a saved deck | Backend integration on real PostgreSQL (Testcontainers + MockMvc, two signed-in players); one mocked-API Playwright flow for the SPA side | Mocking the repository or the database; asserting only the creator's own requests; building the expected deck with the code under test |

## 3. Phased Rollout

Each row is a discrete rollout phase that will open its own change folder
via `/10x-new`. Status moves left-to-right through the values below; the
orchestrator updates Status as artifacts appear on disk.

| # | Phase name | Goal (one line) | Risks covered | Test types | Status | Change folder |
|---|---|---|---|---|---|---|
| 1 | PvP sync contract | Prove two players always see the same match from their own side, with no hidden-information leak and no out-of-turn or cross-match move | #1, #3 | backend integration (two STOMP sessions) | complete | context/archive/2026-12-04-testing-pvp-sync-contract/ |
| 2 | Table playback and queueing | Prove views arriving during playback are never lost, reordered or left stuck, and that a dropped socket resyncs | #2, #5 | SPA component + transport specs; one e2e | complete | context/archive/2026-12-04-testing-table-playback-queueing/ |
| 3 | Time-driven endings | Prove deadline, abandonment and resign end the match correctly for both players, without real time passing | #4 | backend integration with a controllable clock | complete | context/archive/2026-12-04-testing-time-driven-endings/ |
| 4 | Rules invariants across the catalog | Prove the PRD rules hold for every card in both faction decks | #6 | parametrized backend tests | complete | context/archive/2026-12-05-testing-rules-invariants-across-the-catalog/ |

## 4. Stack

The classic test base for this project (test-base profile: meaningful). AI-native tools (if any) carry a
`checked:` date so future readers can see which lines need re-verification.

| Layer | Tool | Version | Notes |
|---|---|---|---|
| backend unit + integration | JUnit 5 + MockMvc (Spring Boot test starters) | Spring Boot 4.1.2 | 26 `*Tests.java` classes (`game/` 12, `api/` 8, `config/` 3, `web/` 2); `./mvnw -B verify` is the CI gate |
| SPA unit + component | Vitest via `ng test` (jsdom) | Vitest ^5.0, Angular ^22.2 | 31 co-located `*.spec.ts` (`match-table/` 12); fake transport in `game/` for the match socket |
| e2e + visual diff | Playwright Test | 1.65.1 | mocked API and STOMP socket, 2 viewports, Linux-only screenshot baselines (`npm run e2e:linux`); see `test-stack.md` |
| database (backend tests) | Testcontainers PostgreSQL (`jdbc:tc:postgresql:19`) + Flyway | Boot BOM | one container per JVM shared by every cached `@SpringBootTest` context; schema from the Flyway migrations only; Docker must run; see §6.6 |
| STOMP two-session integration | `ChannelStompClient` (`api/`, test sources) | — | two signed-in sessions on the real broker channel; used by `PvpMessagingTests` and `PvpSyncContractTests`; see §6.1 |
| controllable clock (backend) | `MutableClock` (`game/`, test sources) | — | replaces the game `Clock` bean (`@Primary` in a nested `@TestConfiguration`, or passed to the constructors in service tests) in 9 test classes; the scheduled sweep is off in tests (`itcardbrawl.deadline-sweep.enabled=false`), tests call `TurnDeadlineSweeper.sweep()` by hand; see §6.4 |

**Stack grounding tools (current session):**
- Docs: none (no Context7 or framework-docs MCP exposed) — versions taken from `pom.xml` and `frontend/package.json`; checked: 2026-12-04
- Search: Exa (exposed, not authenticated) — not used; checked: 2026-12-04
- Runtime/browser: Claude in Chrome (skill available, not used); the repo's own Playwright covers browser checks — no Playwright MCP; checked: 2026-12-04
- Provider/platform: IntelliJ MCP (inspections, coverage runs) — possible coverage evidence for phase research, not used yet; GitHub via `gh` CLI (CI status on PRs); checked: 2026-12-04

## 5. Quality Gates

The full set of gates that must pass before a change reaches production.
"Required for §3 Phase <N>" means the gate is enforced once that rollout
phase lands; before that, the gate is `planned`.

| Gate | Where | Required? | Catches |
|---|---|---|---|
| TypeScript compile + production build (budgets) | local + CI | required | type drift, missing i18n keys (typed messages), style-budget overruns |
| backend tests (`./mvnw -B verify`) | local + CI | required; PvP sync from §3 Phase 1, endings from Phase 3, catalog invariants from Phase 4 | rule, API and messaging regressions |
| SPA tests (`ng test`) | local + CI | required; playback/queue/resync specs from §3 Phase 2 | table and transport regressions |
| e2e on critical flows (Playwright) | CI on PR | required; socket-drop scenario from §3 Phase 2 | broken board, PvP and screen flows |
| visual diff (deterministic screenshots) | CI on PR | required (already wired) | rendering regressions on the board and the four screens |

## 6. Cookbook Patterns

How to add new tests in this project. Each sub-section is filled in once
the relevant rollout phase ships; before that, the sub-section reads
"TBD — see §3 Phase <N>."

### 6.1 Adding a two-player PvP test (sync, hidden information, turn ownership)

Reference tests: `src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java` (agreement, leaks, rejections) and `PvpPublishOrderTests.java` (interleavings). Copy their helpers; do not render a view to compute an expected value.

**Recipe: a new two-player rejection test** (add it to `PvpSyncContractTests`, which already has every helper below):

1. **Context.** `@SpringBootTest` plus a nested `@TestConfiguration` with two `@Primary` beans: `MutableClock` (fixed instant, only ever `advance(...)`d) and `SeededRandom` (`com.example.itcardbrawl.game`, test sources). Autowire `clientInboundChannel` / `clientOutboundChannel` (`@Qualifier`), `ApplicationEventPublisher`, `MatchService`, `MatchStore`, `MutableClock`, `SeededRandom`.
2. **Two players.** `duel(seed)` connects a host and a guest (`new ChannelStompClient(inbound, outbound, events).connect("github", principal, "Gracz")`), subscribes each to `/user/queue/match` and `/user/queue/errors`, calls `random.reseed(seed)` and starts the match with `matchService.startPvp(host Participant.Human, "developers", guest Participant.Human, "testers")`. The host is `Side.PLAYER`; `duel.client(side)` picks a session. Close every client in `@AfterEach`.
3. **Snapshot.** `Entry snapshot = store.find(matchId).orElseThrow()` (`stored(duel)`). Set up any precondition with `store.update(...)` *before* the snapshot (see `placeCharacterFromDeck`); it pushes nothing.
4. **Bad move.** `sendFrame(client, "end-turn" | "play" | "attack", matchId, requestId, turn, extraFields)` sends a SEND frame with whatever ids you choose. Do **not** advance the clock: a move into an expired turn stores the automatic end of turn first, so the entry would change.
5. **Rejected.** `assertRejected(duel, sender, requestId, MatchError.REJECTED | MatchError.STALE, snapshot, step)`: the sender's next `/user/queue/errors` message has that `code` and `requestId`, and `stored(duel)` still `isEqualTo(snapshot)` (the entry record, version included).
6. **No stray push.** `sentinel(duel, step)`: the active side sends a valid end of turn; every member's *next* `/user/queue/match` push must be the sentinel's (the mover's carries its `requestId`, the other's has none, both show turn + 1). A push caused by the bad move would arrive first and fail this.

Every `.as(...)` names the step and the seed (Polish), so a failure reproduces from `random.reseed(seed)`.

**Other patterns:**

- **`ChannelStompClient`** (`api/`, test sources): one STOMP session at the channel level, no server port. Frames go through the real security, CSRF and `@MessageMapping` path; it captures only its own session's outbound messages. `next(type, destination)` waits up to 5 s (`RECEIVE_TIMEOUT`), `nothingReceived(destination)` checks 500 ms of silence (`SILENCE`), `payloads(destination)` drains what arrived. Two clients with one principal name are two tabs of one player.
- **`SeededRandom`**: injected into `MatchFactory`, so the deal and the starting side are reproducible; pick a seed whose deal covers your scenario and keep it as a named constant.
- **Store as oracle.** `pushPair(duel, step)` takes the host's and the guest's next push and checks them against `MatchStore`, side by side: `assertInAgreement` (HP, budget, hand/deck/graveyard counts, board ids and damage, status, turn, mirrored `turn.active`, timer fields, stored deadline) and `assertNoLeaks` (no `instanceId` anywhere in a view from the other side's hand or deck). Use `play(duel, move)` for each valid move so every step is checked.
- **Sentinel push** for "nothing was pushed": prefer it to `nothingReceived` (a fixed silence window proves less and slows the build).
- **Spy gate for interleavings** (`PvpPublishOrderTests`, its own context because of the spy): `@MockitoSpyBean MatchUpdates` and `doAnswer` on `moved(...)` with three `CountDownLatch`es: `entered` (the move committed and reached its publish), `release` (the test lets it go on), `published` (its publish finished). Every `await` uses a timeout (`GATE_TIMEOUT`) so a regression fails instead of hanging. While the move is held, drive the other side of the race (e.g. `clock.advance` past the stored deadline + `sweeper.sweep()`), take those pushes, release, then assert each member's last push equals the stored state.

### 6.2 Adding a match-table playback or queueing test

Reference tests: `frontend/src/app/match-table/match-table.spec.ts`, `describe('queued and stale views')` (queue order, races A/B, the cut-replay leak) and `describe('move correlation')` (race C and its inverse, the same-view guard). Assert what the player sees (turn label, HP, `.opponent-moving`, `[data-fx]`, `.end-turn` enabled), never private fields or call counts.

**Recipe: a new queued-view test** (add it inside `describe('queued and stale views')`, which already has every helper below):

1. **Setup is shared.** The outer `beforeEach` stores `pl` under `LANGUAGE_STORAGE_KEY`, provides `{ provide: MatchTransport, useValue: transport }` (a `FakeMatchTransport` from `game/fake-match-transport.ts`), and `afterEach` calls `vi.useRealTimers()`, then `transport.verify()` and `httpTesting.verify()`. Every move and resync the table makes must be taken with `expectSend` / `expectResync`, or `verify()` fails.
2. **Versioned views.** Build views with `at(version, turn)` (`boardView()` at that server entry `version` and turn number). Give every view an explicit `version`: the table ignores a view of the same `matchId` strictly older than the newest it has shown, so ordering is decided by `version`, not by arrival. A different `matchId` starts afresh.
3. **Render, then freeze time.** `const fixture = await renderAt10()` renders `at(10, 5)` with real timers (the first resync is answered inside), then calls `vi.useFakeTimers()`. Do not install fake timers before the first render.
4. **Make the table busy.** `endTurnIntoReplay(fixture)` ends the turn and answers with `{ ...endTurnResponse(), version: 11 }`, which plays back the computer's turn (`.opponent-moving` present). Other busy states: the player's own FX (`expectSend('attack').reply({ ...view, actions, fxMs })`) or a move in flight (click, do not answer yet).
5. **Deliver during the busy state.** `transport.emit(view)` is a push (no `requestId`); `sent.reply(view)` answers a move; `transport.expectResync().reply(view)` answers a resync; `sent.fail('STALE')` fails a move (the table then resyncs). Call `fixture.detectChanges()` after each.
6. **Step the clock and assert the screen.** `advance(fixture, ms)` (`vi.advanceTimersByTime` + `detectChanges`) through `PLAYBACK_MS`, `IMPACT_MS`, `ATTACK_MS`; after each step assert `turnLabel(element)`, `playerHp(element)` and `button(element, '.end-turn').disabled`. End with one extra `advance` to prove nothing plays twice and the controls are enabled (never stuck busy).
7. **Red first.** Write the case against the current code and confirm it fails for the reason you expect, then fix `match-table.ts`. Record the failing assertion in the commit body (see `dc605a2`).

**Red-first list (cases that were red before this phase's fixes, keep them):**

- **Race A:** an older view after a newer one, idle (newer board stays) and queued (dropped when the queue drains).
- **Race B:** a push while a resync is awaited, then the older resync answer: the push's board stays.
- **Race C:** a view queued while a move is pending, then a newer answer: the board ends on the answer (and the inverse: a queued view newer than the answer is still shown).
- **Older answer still settles:** an answer older than the board is not shown, but the move settles and the next move can be sent.
- **Cut-replay leak:** a replay started while a resync was awaited, cut by a resign answer; a later replay owes no resync (`transport.expectNoResync()`) and keeps its queued view.
- **Guard:** the same view with only a bumped `version` is ignored, so the hand keeps its fly-in.

**Other patterns:**

- **Where the rule lives:** `MatchTable.onView` checks `isStale` on entry, `whenIdle` checks it again when draining `queuedViews`, and `show` records the version (`accept`). `showIfChanged` compares views without `version`. A new queue case belongs here; do not add an ordering layer in the transport.
- **jsdom has no Web Animations API:** a queued view with an attack FX needs the `HTMLElement.prototype.animate` stand-in from the describe's `beforeEach` (removed in `afterEach`).
- **English assertions:** `TestBed.inject(LanguageService).setLanguage('en')` mid-test also asks for a resync (at once, or once a running playback ends); take it with `expectResync()`.
- **Connection state with the fake:** `transport.setConnection('down' | 'up')` drives the table's reconnect reactions without a socket (e.g. "keeps an error other than moveFailed through a reconnect").

### 6.3 Adding a reconnect / resync test

Reference tests: `frontend/src/app/match-table/match-table-reconnect.spec.ts` (table + real transport: resync after a drop, push and GET in both orders, `moveFailed` cleared, connection notice), `frontend/src/app/game/stomp-match-transport.spec.ts` (transport alone) and `frontend/e2e/match-socket.spec.ts` (one browser socket drop). Do not mock the resync: only the network edges are fake.

**Recipe: a new reconnect case** (add it to `match-table-reconnect.spec.ts`, which already has every helper below):

1. **Wiring is shared.** `beforeEach` stores `pl` under `LANGUAGE_STORAGE_KEY` and provides the real transport and `HttpClient`, faking only the edges: `provideHttpClient()`, `provideHttpClientTesting()`, `{ provide: MatchTransport, useClass: StompMatchTransport }` and `{ provide: STOMP_CLIENT_FACTORY, useValue: fakeStompClientFactory(clients) }`. `afterEach` clears `localStorage` and calls `httpTesting.verify()`, so every GET must be flushed.
2. **Connect.** `const { fixture, client } = await connected(matchView(1, 1))` answers the first load, accepts the CONNECT (`client.acceptConnect()`) and flushes the resync GET that follows it. Use `loaded(match)` instead to stay before the first CONNECT. `matchView(version, turn, active?)` builds a PvP view at a server `version`.
3. **Drop and reconnect.** `await dropAndReconnect(client)` (`client.dropSocket()` then `await client.acceptConnect()`); the transport's resync GET is now in flight. To assert the state while down, call `client.dropSocket()` alone and `await fixture.whenStable()`.
4. **Answer in the order under test.** `httpTesting.expectOne({ method: 'GET', url: CURRENT })` takes the resync GET; `.flush(view)` answers it. `client.deliver(MATCH_QUEUE, { requestId: null, view })` is a push. Flush and deliver in the order the race needs, with `await fixture.whenStable()` after each.
5. **Assert the screen.** `turnText(element)`, `.message` (e.g. `moveFailed` gone), `connectionNotice(element)` (the `app-notice`, `role="alert"`, Polish text). `expect(clients).toHaveLength(1)` proves the same client reconnected (no reload, no new transport). A moved-on board needs a newer `version` than the one shown.

**Other patterns:**

- **`FakeStompClient`** (`game/fake-stomp-client.ts`, shared by the transport spec and the table spec): `acceptConnect()` (runs `beforeConnect`, then `onConnect`), `refuseConnect()` (closes before CONNECTED; the transport then probes `GET /api/me`, which the spec must flush), `dropSocket()`, `stompError()`, `deliver(destination, body)`, plus `published` (frames the transport sent) and `subscriptions`. Everything is synchronous except the `beforeConnect` await.
- **Connection state:** `MatchTransport.connection` is `'connecting' | 'up' | 'down'`; it goes `down` only after a successful CONNECT is lost, so a refused first attempt never shows the notice. The table clears only a `moveFailed` error on `down` → `up`.
- **Moves in flight at a drop** fail with `moveFailed` and are not retried; the reconnect resync shows whether the server applied them.
- **E2E socket drop** (`frontend/e2e/mock-match.ts`): `mockMatch(page, view, { current: () => served })` answers each `/api/matches/**` GET with `current()` read per request, so change `served` after the drop to make the newer view reachable only through the reconnect resync. `socket.drop()` closes the latest mocked socket (code 1001); stompjs reconnects as a new session; `await expect.poll(() => socket.sessions()).toBe(2)` waits for it to subscribe. `push()` and `drop()` target the latest session. Install no page clock (the 1 s backoff runs in real time), and prove "no reload" with a `window` marker set by `page.evaluate` plus a `framenavigated` counter on the main frame. Assert behaviour and text, no screenshot.
- **Heartbeats (server side):** a backend test, not e2e. `ChannelStompClient.connectWithHeartbeat(...)` returns the CONNECT_ACK; assert `SimpMessageHeaderAccessor.getHeartbeat` (see `MatchMessagingTests`). The e2e mock answers `heart-beat:0,0`, so a frozen page clock elsewhere keeps working.

### 6.4 Adding a time-driven ending test (deadline, abandonment, resign)

Reference tests: `src/test/java/com/example/itcardbrawl/game/TurnDeadlineSweeperTests.java` (PvP counter rules, abandonment through the sweep, a read and a late move, finished match left alone), `game/MatchServiceTests.java` (deadline boundary, abandoning a computer match) and `api/PvpMessagingTests.java` (abandonment and resign reaching both players over STOMP). Game time never passes for real: no `Thread.sleep` for game time, only `clock.advance(...)`.

**Pick the layer first.** A rule about *when* a turn ends or *who* loses (the count, its reset, the boundary, the three paths, vs the computer) goes in the service tests: internal state is the contract there. "Both players are told why" goes in `PvpMessagingTests`: a green service test does not prove the push reached the other player, in their language.

**Recipe: a new service-level timing test** (add it to `TurnDeadlineSweeperTests` for PvP, `MatchServiceTests` vs the computer):

1. **Wiring is in the fields.** A `MutableClock` at a fixed instant is passed to `MatchService`, `InviteService`, `RematchService` and the `TurnDeadlineSweeper` built by hand; no Spring context. `TurnDeadlineSweeperTests` records every `TurnTimedOut` in `events` and makes the host start (`Side.PLAYER`).
2. **Start.** `service.startPvp(HOST, "developers", GUEST, "testers")` (or `service.start(KEY, "developers")` vs the computer, with `service(true)` so the player starts).
3. **Drive turns with the helpers.** `hostTimesOut()` (advance + `sweeper.sweep()`), `hostTimesOutPastTheStoredDeadline()`, `hostEndsTurn()`, `guestEndsTurn()`, `hostPlaysACardAndAttacks()` (plays, does not end the turn). Vs the computer, `advancePastTheStoredDeadline(matchId)` then `service.expire(matchId)` (what the sweep calls).
4. **Advance from the stored deadline.** `advancePastTheStoredDeadline()` moves to `entry().turnDeadline()` + 1 ms. A card play extends the deadline (bonus) and a playback delays it, so a fixed offset after a play is wrong; never compute it with `FxTimings`. The deadline is exclusive: exactly at it nothing changes, 1 ms after it the turn ends.
5. **Pick the path that notices the timeout.** The sweep (`sweeper.sweep()`, publishes to everyone); a lazy read (`service.current(playerKey)`, the caller gets the answer, `causedBy` is the caller); a late move (`service.move(...)` after the deadline: the timeout is *stored first*, then `StaleMoveException`; the mover sees it on its next `current`).
6. **Assert internal state.** `Match.status()`, `Match.result()` (`new MatchResult(Side.OPPONENT, EndReason.ABANDONED)` when the host abandons), `entry().timeouts(side)`, `turnDeadline()` (null once finished), and `events` (`causedBy`, `outcome().match().result()`). Expected values are the rule itself (PRD FR-009: 3 own turns in a row ended by the time limit), not the engine's output.

**Recipe: a new "both players are told" test** (add it to `PvpMessagingTests`, which already has every helper below):

1. **Context.** The class's nested `@TestConfiguration` provides a `@Primary MutableClock`; autowire it with `TurnDeadlineSweeper`, `MatchStore` and `MatchService`. The context (and its clock) is shared across tests and only moves forward: derive every time from the stored deadline, never from a fixed instant.
2. **Two players.** `Table table = table()` connects two `ChannelStompClient`s and starts a PvP match; `table.active()` / `table.waiting()` pick the sides.
3. **Set each player's language.** A client's language is the one on its last frame (Polish until it sends one). Have each player send one frame in its language, e.g. an end of turn on the other's turn, and take the `REJECTED` error from `/user/queue/errors`.
4. **Drive time.** `activeTimesOutBySweep(matchId, active, waiting)` (advance past the stored deadline, `sweeper.sweep()`, take both `IN_PROGRESS` pushes); `endsTurn(matchId, mover, waiting, language)` (an end of turn over STOMP, both pushes taken). For the final timeout, `advancePastTheStoredDeadline(matchId)` then `sweeper.sweep()` or a late frame.
5. **Assert the rendered JSON of both pushes.** `$.view.status` (`FINISHED`), `$.view.result.reason` (`ABANDONED` / `RESIGNED`), `$.view.result.winner` (relative to the viewer: `OPPONENT` for the loser, `PLAYER` for the winner) and `$.view.log[*].text` containing a literal sentence written in the test, e.g. "Przegrywasz: opuszczasz partię — czas tury minął 3 razy z rzędu" / "You win: your opponent abandoned the match — 3 turns in a row timed out". Never render the expected text with `MatchLogFormatter`.
6. **Late move ordering.** A frame after the deadline stores the ending and pushes it to the *other* player only; the mover gets `STALE` on `/user/queue/errors` and no match push (`nothingReceived("/user/queue/match")`, a receive window, not a sleep). Its next read shows the ending: render `matchService.current(playerKey)` with `MatchViewRenderer` and assert the same fields.

**Other patterns:**

- **Who resets the count:** only the player's own end of turn. Plays, attacks and the opponent's moves do not; a timeout after a reset starts again from 1. Resign ends the match on either side's turn.
- **A single timeout has no reason text:** it logs the same turn end as a manual one; "told why" applies to abandonment and resign only.
- **The sweep visits only timed matches** (`MatchStore.timedMatchIds()`: a player to move with a deadline). A finished match swept later keeps the same stored entry and version (`finishedMatchIsNotTouchedBySweep`).
- **Known gap (F4):** `TurnView` carries no deadline or remaining time; the SPA counts down from `timeLimitSeconds + bonusSeconds`, so the shown countdown can drift (e.g. a background tab) from the server deadline. Not tested; it needs its own change.

### 6.5 Adding a rule or card test

Reference tests (all in `src/test/java/com/example/itcardbrawl/game/`): `CardRulesTests` (each catalog card does exactly what its data says; modifier and keyword reveals), `CardLimitsTests` (each card at the edge of a PRD limit), `GeneratedCardRulesTests` (allowed effect combinations no catalog card uses yet), `CatalogGamesTests` (200 seeded games with the real decks, rules checked after every move) and `MatchRulesTests` (the rule constants pinned to the PRD numbers). Pure `MatchEngine`, no Spring context.

**The oracle rule.** The expected value comes from the card's own data (`card.cost()`, `card.effects()`, `card.ability()`) and from PRD literals (30 HP, budget 10, hand 10, board 5), never from engine code: no `MatchRules` constants, `CharacterStats.of`, `CardPricing` or engine output. `legalMoves` may *choose* a move or target, never give the expected value. A balance change in `factions.json` then needs no test edit, and a rule change needs a visible one.

**Recipe: a test for a new card or a new rule**

1. **Build the state with `MatchStates`** (static imports): `match(player, opponent)` (turn 1, PLAYER to move) or `match(turn, activeSide, player, opponent)`, `side()` with `hp`, `budget(current, max)`, `hand`, `deck`, `board`, `graveyard`, `activeEvents`; `withBoard` / `withCharacter` change one board of an existing match and `finished(match, result)` ends it; `instance(id, card)` puts a real catalog card in a zone; `ENGINE` plays moves; `assertIllegal(...)` for a rejected move. No private builders in the test class: a missing kind of position goes into `MatchStates`.
2. **Take the cards from `CatalogCards`**, never a list of ids: `all()` (every catalog card, off-deck ones included), `characters()`, `events()`, `withEffect(kind)`, `withAbility(keyword)`, `withModifierOrKeyword()`. Wrap a filtered source in `nonEmpty("<opis>", ...)` so an empty source fails instead of running 0 cases. Use `@ParameterizedTest(name = "{0}")` and name the card id in every Polish `.as(...)`.
3. **A new card needs no new test.** The parameter sources read the catalog, so the card is picked up by every rule its data makes apply. Run `CardRulesTests`, `CardLimitsTests` and `CatalogGamesTests`: a card no seeded game ever plays fails the coverage check, so look at why random play can't play it.
4. **A new effect kind, scope or ability keyword:**
   - **Immediate effect** (changes numbers at the moment of play): add its arithmetic to `ExpectedOutcome.afterPlay`, written from the PRD and the effect table, not from the engine. `CardRulesTests.assertDoesExactlyWhatItsDataSays` plays every card from the reference position (both players at HP 20, budget = cost, wounded characters on both boards) and compares the snapshot. Pick the position so that the effect is visible and no other rule interferes.
   - **Modifier or keyword** (acts later): add a reveal to `CardRulesTests.assertModifiersAndKeywordsShow`: play the card, then make the move that shows the effect (an attack, a rejected attack, an end of turn), plus the control case after the duration expires.
   - **A limit it touches** (HP ≤ 0, heal cap, full hand, empty deck, budget 10, full board): add a case to `CardLimitsTests` with the card at the edge (e.g. the damaged player at exactly the amount, then one HP more), selected by data.
   - **Allowed but unused combinations** are covered by `GeneratedCardRulesTests` without any edit: it generates one card per (kind, scope) that `EffectKind.acceptsScope` allows and no catalog card uses, and reuses the checks above. The set shrinks by itself when a real card adopts a combination.
5. **A new universal rule** (holds after every move of every game): add a check to `CatalogGamesTests`, using literals and zone counts only. The message names the seed, the cell, the move and the turn, so a failure reproduces from the seed alone.
6. **A changed PRD number:** change the literal in `MatchRulesTests` together with `MatchRules`; it is meant to fail first.
7. **Deliberate break:** break the rule in `MatchEngine` (or `CharacterStats`) by hand, run the one class (`./mvnw -B test -Dtest=CardRulesTests`), see the case for the card go red, then `git checkout -- <file>`. Red first: a case that fails on the current engine stays as a test and the engine is fixed in the same change.

**Other patterns:**

- **Seeded games:** `RandomPlayer(engine, random, side)` plays either side; `nextMove(...)` picks one move, so the rules can be checked between every two states. A small `RandomGenerator` wrapper fixes the starting side per cell (`nextBoolean`) and sends the rest to `SeededRandom(seed)`. 200 games take about 0.5 s.
- **Generated combinations:** when a generated source is empty (every combination is used by a real card), its test shows one skipped case that says why (`assumeTrue`), never 0 cases.
- **Card conservation:** each side's deck + hand + board + graveyard + active events stays 30 (31 for the side with the bonus card); a burned card goes to the graveyard. Instance ids are unique across both sides.
- **A check the numbers can't see:** after a killing hit the remaining effects of the card stop. With today's catalog only the log shows it (it ends with exactly one `MatchEnded`), because the only later effect, DRAW, already stops on a finished match.

### 6.6 Adding a Testcontainers-backed MockMvc test (decks, ownership, persistence)

Reference tests: `src/test/java/com/example/itcardbrawl/api/DeckControllerTests.java` (deck CRUD, two-player ownership, rules, limits, a deck the catalog broke, seeding once under a race), `api/MatchControllerTests.java` and `api/InviteControllerTests.java` (the chosen deck on every match start, snapshots, 404/409) with the shared helpers in `api/MatchDecks.java`. Risk #7.

**Recipe: a new two-player ownership or persistence test**

1. **Context.** Plain `@SpringBootTest` + `@AutoConfigureMockMvc`; nothing else to wire. `src/test/resources/config/application.properties` points the datasource at `jdbc:tc:postgresql:19:///itcardbrawl`, so the first context starts one PostgreSQL container for the whole JVM and Flyway migrates it as in production (`ddl-auto=validate`). Docker must be running. Do not add `@Testcontainers`/`@Container` or a second container: every cached context shares this one, within the Hikari cap of 5 connections each.
2. **Isolate by player, not by cleanup.** The database is shared by every test and context and never reset. Give each test fresh players (`Player.fresh()`: `player-<uuid>`, key `github:<name>`) and assert only on their rows, never on table-wide counts. No `@Transactional` rollback on MockMvc tests: the request runs in its own transaction.
3. **Sign in and CSRF.** `login(player)` is `oauth2Login()` with the `github` registration and the player's `sub`; writes need `withCsrf(request)` (the `XSRF-TOKEN` cookie as the `X-XSRF-TOKEN` header, as the SPA sends it). Copy both helpers from `DeckControllerTests` or `InviteControllerTests`.
4. **Arrange through the API or the service.** `list(player)` seeds the 2 starter decks on a first read; `deckService.create(key, Language.PL, name, factionId, entries)` makes a specific deck (e.g. `MatchDecks.edited(catalog, factionId)`, one card swapped). Build expected decks from `catalog.deckEntries(...)` plus a literal swap, never from the code under test.
5. **Break a saved deck with SQL only.** A deck the catalog no longer allows cannot be made through the API: `jdbc.update(...)` on `deck_cards` (e.g. replace `neu-coffee` with an unknown `neu-retired`), then expect `valid: false` with its `problems`, and 409 `DECK_INVALID` on a match start.
6. **Assert both sides.** The owner's request succeeds; the other player's GET/PUT/DELETE and every match start with that id answer 404 `DECK_NOT_FOUND` and change nothing (re-read as the owner). For "the match plays this deck" compare `MatchDecks.heldCardIds(store, key)` (hand + deck) with `MatchDecks.cardIds(deck)`.

**Other patterns:**

- **Races on first use.** Call the service from two threads behind a `CyclicBarrier` with a timeout (`parallelFirstListsSeedOnce`); assert the end state (exactly 2 starter decks, no error), not the interleaving.
- **Snapshots.** An invite or a rematch offer keeps the deck as it was when picked: edit or delete the deck after creating the invite, then join and compare the host's cards with the original deck (`inviteKeepsTheHostsDeckAsItWasWhenCreated`).
- **Mapping is part of the contract.** Assert the stable `$.code` (`DECK_NOT_FOUND`, `DECK_INVALID`, `DECK_NAME_TAKEN`, `DECK_LIMIT`, `LAST_DECK`) and `$.problems[*].code`; never the Polish `message`.
- **SPA side.** `frontend/e2e/decks.spec.ts` drives My decks → editor → new match → delete against a stateful in-test deck store (mocked API) and checks the `deckId` the match start sends; the screens and `ui/deck-list` have their own component specs.

### 6.7 Per-rollout-phase notes

(Appended by each rollout phase's final sub-phase: 2–3 lines on anything surprising it taught.)

- **Phase 1 (PvP sync contract):** the move-vs-sweep publish race was real (red before the fix). Pushes now follow commit order through an entry version: per match and side, a strictly older push is dropped, and the mover gets the stored state with its `requestId` instead. Views are rendered outside the per-match lock, because rendering under it deadlocked against `RematchService`.
- Phase 3 inherits: the sweep race is covered at publish level, but time-driven endings (abandonment, resign rules) are not. The SPA turn clock drifts in a background tab (follow-up in `context/changes/testing-pvp-sync-contract/change.md`).
- **Phase 2 (Table playback and queueing):** archived PvP finding F2 (a delayed resync rolls back a newer move) was recorded as fixed but no code had changed; races A/B/C and a leaked `reloadAfterReplay` were all red. The fix is a version rule: every `MatchView` carries the server entry `version`, and the table ignores a strictly older view of the same match from any source (push, answer, resync, queue). The broker had no heartbeats, so a half-open socket was never detected; it now offers 10 s each way (its scheduler must not be a bean, or it takes over Boot's STOMP channel executors).
- Phase 3 inherits: views are now ordered by `version` end to end, so a time-driven ending pushed to a player must carry a version no older than the board shown, or the table ignores it. The connection notice and `moveFailed` clearing rely on `MatchTransport.connection`; the background-tab clock drift is still open.
- **Phase 3 (Time-driven endings):** "real time has to pass" was already refuted (`MutableClock` in 9 classes); the gap was that no test showed either player *receiving* an abandonment. The Polish reason said "bez ruchu" while the rule counts turns ended by the time limit, moves or not; it now reads "czas tury minął 3 razy z rzędu". Archived PvP review F6 ("sweep uses an index of timed turns") was marked fixed with no code; the sweep now visits only matches with a running timed turn (`timedMatchIds()`, a filtered scan, not an index). F4 (remaining time in `TurnView`) is still not in the code.
- Phase 4 inherits: a card play extends the turn deadline, so a test that plays cards and then needs a timeout must advance from the stored `turnDeadline`, not by a fixed offset.
- **Phase 4 (Rules invariants across the catalog):** no red-first finding: all 31 cards, 18 generated combinations and 200 seeded games passed on the current engine, and every deliberate break was caught. Two checks needed more than numbers: the `break` after a killing hit is visible only in the log (one `MatchEnded`, last), and a modifier aimed at a single TARGET character must be revealed on that character, not on a new one. `EMPTY_DECK` also ends a match mid-turn when a side's own DRAW card meets an empty deck, not only at turn start.

## 7. What We Deliberately Don't Test

Exclusions agreed during the rollout (Phase 2 interview, Q5). Future
contributors should respect these unless the underlying assumption changes.

- **OAuth sign-in itself (GitHub/Google round trip)** — handled by Spring Security, hard to exercise locally; existing security config tests stay as they are. Re-evaluate if a custom login step is added. (Source: Phase 2 interview Q5.)
- **Matches surviving a deploy or restart** — in-memory by design. Re-evaluate when persistence lands (`pvp-stats`). (Source: PRD Non-Goals.) Decks persist since `deck-builder`; matches, invites and rematch offers still do not.
- **The real backend in e2e** — Playwright mocks the API; deck ownership and rules are proven by the Testcontainers-backed backend tests (§6.6). (Source: `deck-builder` plan, What We're NOT Doing.)

## 8. Freshness Ledger

- Strategy (§1–§5) last reviewed: 2026-12-04
- Stack versions last verified: 2026-12-04
- AI-native tool references last verified: 2026-12-04

Refresh (`/10x-test-plan --refresh`) when:

- a new top-3 risk surfaces from the roadmap or archive,
- a recommended tool's `checked:` date is older than three months,
- the project's tech stack changes (new framework, new test runner),
- §7 negative-space no longer matches what the team believes.
