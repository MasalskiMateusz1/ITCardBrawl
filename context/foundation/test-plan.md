# Test Plan

> Phased test rollout for this project. Strategy is frozen at the top
> (§1–§5); cookbook patterns at the bottom (§6) fill in as phases ship.
> Read before writing any new test.
>
> Refresh: re-run `/10x-test-plan --refresh` when stale (see §8).
>
> Last updated: 2026-12-04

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

High-impact × low-likelihood scenarios that are deliberately not in this map: all in-memory matches ending on deploy or restart (PRD Non-Goals accepts it).

### Risk Response Guidance

| Risk | What would prove protection | Must challenge | Context `/10x-research` must ground | Likely cheapest layer | Anti-pattern to avoid |
|---|---|---|---|---|---|
| #1 | After every move, both players' views agree on board, HP, turn and deadline (each from its own side), and the waiting player receives the push without asking | "The mover's answer is correct, so the other side is correct too" | How a move becomes two viewer-relative views; how pushes reach each member (user destinations, sessions); ordering between the answer and the push | Backend integration over the real STOMP channel with two signed-in sessions | Asserting only the mover's response; mocking the push mechanism away |
| #2 | Every view that arrives during a playback or FX is shown after it, in arrival order, exactly once, and the table always returns to a usable state | "A green playback test means queued views are handled" | What makes the table busy; which views queue vs. apply at once; how a resync drops queued views; timer and animation durations | SPA component spec with a fake transport and fake timers, asserting what the player sees | Asserting internal signals or call counts instead of rendered state |
| #3 | One player's view never contains the opponent's hand cards or deck order; a move out of turn, for the other side or another match is rejected and the state is unchanged | "Signed in means it is your match and your turn" | Where the viewer is resolved from the session; what the opponent part of a view may contain; how a move is matched to a match and a side | Backend integration (two players, one match) | Expected values copied from the view renderer itself (oracle problem) |
| #4 | At the deadline the turn ends for both; on the 3rd consecutive timeout the right side loses and both are told why; resign works on either turn and ends it for both | "Real time has to pass to test this" | The time source and deadline sweep; the timeout counter and its reset; how endings are pushed to both members | Backend with a controllable clock | Wall-clock waits or sleeps; checking only one side's notification |
| #5 | After a dropped socket the table resyncs to the server state with no reload, and a stale answer cannot overwrite the newer view | "The mocked socket in e2e proves reconnect works" | The reconnect trigger, resync request and its cancellation; what happens to a move in flight when the connection drops | SPA transport spec (reconnect + resync); one e2e socket-drop scenario | Mocking the resync itself |
| #6 | Each PRD rule holds for every card in the catalog, not just the hand-picked example cards | "The existing game tests already cover the rules" | Where the catalog is loaded for tests; which rules are enforced centrally vs. per card; existing game test fixtures | Parametrized backend tests over the whole catalog | Expected values computed with the engine's own helpers |

## 3. Phased Rollout

Each row is a discrete rollout phase that will open its own change folder
via `/10x-new`. Status moves left-to-right through the values below; the
orchestrator updates Status as artifacts appear on disk.

| # | Phase name | Goal (one line) | Risks covered | Test types | Status | Change folder |
|---|---|---|---|---|---|---|
| 1 | PvP sync contract | Prove two players always see the same match from their own side, with no hidden-information leak and no out-of-turn or cross-match move | #1, #3 | backend integration (two STOMP sessions) | change opened | context/changes/testing-pvp-sync-contract/ |
| 2 | Table playback and queueing | Prove views arriving during playback are never lost, reordered or left stuck, and that a dropped socket resyncs | #2, #5 | SPA component + transport specs; one e2e | not started | — |
| 3 | Time-driven endings | Prove deadline, abandonment and resign end the match correctly for both players, without real time passing | #4 | backend integration with a controllable clock | not started | — |
| 4 | Rules invariants across the catalog | Prove the PRD rules hold for every card in both faction decks | #6 | parametrized backend tests | not started | — |

## 4. Stack

The classic test base for this project (test-base profile: meaningful). AI-native tools (if any) carry a
`checked:` date so future readers can see which lines need re-verification.

| Layer | Tool | Version | Notes |
|---|---|---|---|
| backend unit + integration | JUnit 5 + MockMvc (Spring Boot test starters) | Spring Boot 4.1.2 | 26 `*Tests.java` classes (`game/` 12, `api/` 8, `config/` 3, `web/` 2); `./mvnw -B verify` is the CI gate |
| SPA unit + component | Vitest via `ng test` (jsdom) | Vitest ^5.0, Angular ^22.2 | 31 co-located `*.spec.ts` (`match-table/` 12); fake transport in `game/` for the match socket |
| e2e + visual diff | Playwright Test | 1.65.1 | mocked API and STOMP socket, 2 viewports, Linux-only screenshot baselines (`npm run e2e:linux`); see `test-stack.md` |
| STOMP two-session integration | none yet | — | see §3 Phase 1 |
| controllable clock (backend) | none yet | — | see §3 Phase 3 |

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

- TBD — see §3 Phase 2 for the view-during-playback (shown after, in order, once) and never-stuck patterns.

### 6.3 Adding a reconnect / resync test

- TBD — see §3 Phase 2 for the dropped-socket resync and stale-answer patterns.

### 6.4 Adding a time-driven ending test (deadline, abandonment, resign)

- TBD — see §3 Phase 3 for the controllable-clock pattern.

### 6.5 Adding a rule or card test

- TBD — see §3 Phase 4 for the whole-catalog invariant pattern.

### 6.6 Per-rollout-phase notes

(Appended by each rollout phase's final sub-phase: 2–3 lines on anything surprising it taught.)

- **Phase 1 (PvP sync contract):** the move-vs-sweep publish race was real: the race test was red before the fix (the waiting player's last view showed turn 1 while the store held turn 2). `MatchUpdates` now publishes per match under a lock and drops a push older than the last version sent to that side (the mover gets the current stored state with its `requestId` instead); `MatchStore.update` must not bump the version when the change returns `current` (expiry is a no-op read), and equal versions still publish because a rematch re-publishes the same finished entry.
- Phase 3 inherits: the sweep race is covered at publish level; time-driven endings (abandonment after consecutive timeouts, resign rules) are not. Also seen: the SPA turn clock drifts in a background tab (follow-up in `context/changes/testing-pvp-sync-contract/change.md` Notes).

## 7. What We Deliberately Don't Test

Exclusions agreed during the rollout (Phase 2 interview, Q5). Future
contributors should respect these unless the underlying assumption changes.

- **OAuth sign-in itself (GitHub/Google round trip)** — handled by Spring Security, hard to exercise locally; existing security config tests stay as they are. Re-evaluate if a custom login step is added. (Source: Phase 2 interview Q5.)
- **Matches surviving a deploy or restart** — in-memory by design. Re-evaluate when persistence lands (`pvp-stats`). (Source: PRD Non-Goals.)

## 8. Freshness Ledger

- Strategy (§1–§5) last reviewed: 2026-12-04
- Stack versions last verified: 2026-12-04
- AI-native tool references last verified: 2026-12-04

Refresh (`/10x-test-plan --refresh`) when:

- a new top-3 risk surfaces from the roadmap or archive,
- a recommended tool's `checked:` date is older than three months,
- the project's tech stack changes (new framework, new test runner),
- §7 negative-space no longer matches what the team believes.
