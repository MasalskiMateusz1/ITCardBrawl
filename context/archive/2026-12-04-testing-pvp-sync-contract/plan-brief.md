# PvP Sync Contract (test-plan Phase 1) — Plan Brief

> Full plan: `context/changes/testing-pvp-sync-contract/plan.md`
> Research: `context/changes/testing-pvp-sync-contract/research.md`

## What & Why

Prove two things: that two PvP players always see the same match from their own side, and that no view leaks the other side's hand or deck. Out-of-turn, foreign-card and cross-match moves must be rejected without changing anything. These are the test plan's top risks: #1 (desync or freeze) and #3 (leak or abuse). One real desync path found while planning is fixed in the same change: a move and the deadline sweep can publish in reverse commit order.

## Starting Point

`PvpMessagingTests` already drives the real STOMP channel, push path and broker with two signed-in players, with no socket. It checks only that both get a push, and that the mover's hand ids are absent after one move. Nothing compares the two views, checks deck ids, or checks that a rejected move left the state alone. Publishing happens after the CAS, outside any lock, and views carry no version.

## Desired End State

`./mvnw -B verify` runs these checks:
- **Agreement.** Board, HP, budget, counts, turn, active side and timer agree between the two views and with the stored match. This holds after every push in a scripted game, in 3 seeded random games to the end, after a sweep timeout, and across two tabs of one player.
- **No leaks.** No view contains a hidden id of the other side.
- **Rejections.** Bad moves are rejected with the right code, leave the stored entry equal, and push nothing.
- **Ordering.** After an interleaved move and timeout, both players end on the latest state.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Test layer | Channel-level (real inbound channel, `MatchUpdates`, publisher, simple broker; no socket) | Nothing in the push path is mocked, and the infrastructure exists; a real socket needs a test-only login seam | Plan |
| Oracle | The stored `Match`, mapped to absolute sides; never the renderer | Avoids the oracle problem the test plan warns about | Research |
| "Every move" | Scripted sequence + seeded random legal-move walk (3 seeds) | Explicit move types plus unusual states | Plan |
| Determinism | `@Primary` reseedable `RandomGenerator` in the test context | Reproducible decks; `InviteService` keeps its own random | Plan |
| Deadline agreement | View `timeLimitSeconds`/`bonusSeconds` + store `turnDeadline` on `MutableClock` | No API change for a test phase | Plan |
| "No stray push" | Sentinel move: each member's next push must be the sentinel's | Deterministic, no sleep-and-hope | Plan |
| Bugs found | Fix locally when it is a few lines with no API change; otherwise `@Disabled` + follow-up change | Lands green without hiding defects | Plan |
| Move-vs-sweep race | In scope: red test first, then the fix | It is a concrete freeze path for risk #1 | Plan |
| Race fix | Entry version + per-match ordered publish in `MatchUpdates` + `setPreservePublishOrder(true)` | Server never sends an older view after a newer one; no SPA change | Plan |
| Harness | Shared `ChannelStompClient`; both messaging test classes switched to it | One harness for this and later phases | Plan |
| Two tabs | One test proving both sessions of a player get the push | Turns a javadoc claim into a tested fact | Plan |

## Scope

**In scope:**
- Shared test client.
- Seeded random source.
- `PvpSyncContractTests`, covering agreement, leaks, rejections and two tabs.
- `PvpPublishOrderTests`, covering the race.
- The version and ordered-publish fix in `MatchStore`, `MatchOutcome`, `MatchService`, `MatchUpdates` and `WebSocketConfig`.
- Test-plan §6.1 and §6.6.

**Out of scope:**
- A real-socket test or a test login seam.
- A deadline field in the view.
- SPA changes (Phase 2).
- Time-driven ending rules (Phase 3).
- Larger fixes for anything the tests uncover.

## Architecture / Approach

Tests send STOMP frames into `clientInboundChannel` as two (or three) principals and read per-session pushes from `clientOutboundChannel`. Each check reads `MatchStore` after a push pair and compares both views, mapped to absolute sides, against it. For the race, a `@MockitoSpyBean` gate holds the move's publish while the sweep commits and publishes on the test thread. The fix stamps each committed entry with a version; `MatchUpdates` then publishes per match and per player in version order:
- An outdated mover push becomes the current state, keeping its `requestId`.
- An outdated non-mover push is dropped.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Shared harness + seeded decks | One channel-level client; reproducible deals | Refactor breaks existing messaging tests |
| 2. Sync and leak contract | Agreement + leak checks over scripted, random-walk, sweep, two-tab scenarios | Side mapping in the oracle itself is wrong |
| 3. Rejected moves change nothing | Four rejection cases with entry-equality and sentinel checks | Clock drift into the deadline branch mutates state |
| 4. Ordered publishing | Red race test, then version + ordered publish | Deadlock or lost `requestId` in the new lock |
| 5. Document the pattern | Test-plan §6.1 and §6.6 | — |

**Prerequisites:** none. The `pvp-stats` change should rebase onto the new `Entry.version`.
**Estimated effort:** ~3–4 sessions across 5 phases. Phases 2 and 4 are the heavy ones.

## Open Risks & Assumptions

- **The random walk may surface rare side-mapping bugs.** Each one is handled by the bug policy, which can grow the phase.
- **The race test relies on the inbound channel running handlers off the test thread** (Spring's default executor). If that changes, the gate needs its own thread.
- **The test client subscribes to `clientOutboundChannel` and is assumed to see per-session order once `preservePublishOrder` is on.** If not, the race test asserts on the per-player last view, which is still correct.
- **A dropped non-mover push loses its replay animation.** The newer push already shows the result.

## Success Criteria (Summary)

- A side-mapping slip or a leaked hidden id makes `PvpSyncContractTests` fail. This is proven by the deliberate breaks in Phase 2.
- A bad move cannot change the stored state or reach another player. This is proven by the rejection cases and a deliberate break in Phase 3.
- A move and a timeout at the deadline no longer leave one player on a stale table. This is proven by `PvpPublishOrderTests` and a two-browser check.
