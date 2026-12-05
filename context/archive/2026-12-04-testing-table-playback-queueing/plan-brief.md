# Match-Table Playback, Queueing and Reconnect — Plan Brief

> Full plan: `context/changes/testing-table-playback-queueing/plan.md`
> Research: `context/changes/testing-table-playback-queueing/research.md`

## What & Why

Rollout Phase 2 of `context/foundation/test-plan.md` covers two risks:

- **Risk #2:** match views that arrive during a replay or FX could be lost, shown out of order, or leave the table stuck.
- **Risk #5:** after a dropped socket, the board could stay stale until a page reload.

Research showed that these are live bugs, not just missing tests. The worst is a stale resync answer rolling the board back over a newer move. The archived PvP review (F2) recorded it as fixed, but no fix was ever committed. So this change writes the tests red first and then fixes what they catch.

## Starting Point

Every view reaches the table through one dispatcher (`onView`). A view that arrives while the table is busy waits in a FIFO queue. Resync answers and pushes look identical (`requestId: null`), and views carry no version, so the client cannot tell old from new. The server already orders its STOMP pushes by an entry version (Phase 1), but never sends that version to the client.

## Desired End State

- Every view carries the server entry version. The table ignores anything older than what it already accepted for that match, whether it is a push, a move answer, a resync or a queued view.
- Queued views are shown in arrival order and each at most once, and the table always becomes usable again.
- A socket drop shows a "reconnecting" notice. The reconnect resyncs the board without a reload, and a misleading "Could not make the move" message is cleared.
- Heartbeats detect silent drops.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Fix bugs in a test phase | Yes. Fix races A/B, race C, the `reloadAfterReplay` leak and the leftover `moveFailed`, each red first | The tests then guard correct behaviour, as Phase 1 did with the publish race | Plan |
| Freshness mechanism | Server entry version in `MatchView`; the table drops strictly older views (same match id) | One rule fixes races A, B and C exactly, with no extra GETs | Plan |
| Transport-level invalidation | Not used | The version makes it redundant; one mechanism to maintain | Plan |
| Race C (older queued view after the pending answer) | Fixed by the same version check at drain time | It is reachable with two tabs, and the version makes it cheap | Plan |
| Connection notice | Minimal `ui/notice`, pl and en strings, shown only after an established socket drops | Players see why the board is frozen, and screenshot baselines stay unchanged | Plan |
| Heartbeats | Enabled on the simple broker (10 s, with a TaskScheduler) | Detects half-open connections so the reconnect actually starts | Plan |
| e2e | One socket-drop scenario on an extended STOMP mock | Only a browser exercises real stompjs reconnect and close events | Plan |
| Refactor of `match-table.ts` | None; tests use the DOM and transport only | The extraction is already a queued follow-up; tests survive it | Plan |
| Cheapest layers | Fake-transport table specs, then real-transport table specs, then one e2e | Matches the test plan's cost-times-signal rule | Research |

## Scope

**In scope:**

- `MatchView.version` (backend and SPA) and all fixtures.
- Table queue and freshness specs, plus the version rule and leak fix.
- Shared `FakeStompClient`, and table-plus-real-transport specs.
- The `moveFailed` clear, the connection notice and broker heartbeats.
- One e2e test and the test-plan cookbook §6.2, §6.3 and §6.6.

**Out of scope:**

- Ordering across different match ids.
- Restructuring `match-table.ts`.
- Retrying a failed move.
- The background-tab clock drift.
- A screenshot of the notice.
- A real-backend e2e.

## Architecture / Approach

1. **Backend.** `MatchViewRenderer` copies `MatchOutcome.version()` (Phase 1) into the view.
2. **SPA table.** The table tracks the highest version it accepted per match id and checks every incoming view against it twice:
   - when the view arrives, in `onView`;
   - when it leaves the queue, in `whenIdle`.

   An older pending answer still settles the move but is not shown.
3. **Transport.** It exposes its connection state as a read-only signal. The table uses it for the notice and to clear `moveFailed`.
4. **Tests.** Each layer is proven at the cheapest level that shows the real behaviour:
   - fake-transport specs for the queue;
   - real `StompMatchTransport` with a fake stompjs client and `HttpTestingController` for reconnect;
   - one Playwright scenario for the browser.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Version in match views | `version` in every view, fixtures updated, no behaviour change | Many fixtures to touch |
| 2. Queue, playback and the stale-view rule | Red-first queue and race specs; version rule; leak fix | Choosing what counts as "accepted" (replay steps vs. final view) |
| 3. Reconnect through the real transport | Shared fake stompjs client, reconnect specs, `moveFailed` fix | Wiring the real transport into a component spec |
| 4. Connection notice and heartbeats | Notice, i18n, broker heartbeats with a backend test | The notice must not appear on screens that never connect |
| 5. Socket-drop e2e | Mock `drop()`, per-call GET; one stable scenario | The 1 s reconnect delay versus the frozen page clock |
| 6. Document the pattern | Test-plan §6.2, §6.3, §6.6; `test-stack.md`; F2 note | — |

**Prerequisites:** Phase 1 of the test plan is archived (entry version and ordered pushes on the server).
**Estimated effort:** ~3–4 sessions across 6 phases.

## Open Risks & Assumptions

- **Two failing tests are inferred, not yet run.** The leak and race C were found by reading the code; Phase 2 confirms them red before fixing.
- **The pending-replay clear bumps the version without a push.** An unrelated GET can therefore make the shown version jump. This is harmless, because later pushes are newer still, but the identical-view guard must ignore `version`.
- **The heartbeat TaskScheduler must not clash with existing scheduling.** The deadline sweep is disabled in tests by a property.

## Success Criteria (Summary)

- No view older than the board already shown ever replaces it, in any arrival order. The specs for races A, B and C prove it.
- After a socket drop the player sees a notice, and then the current board without a reload. The e2e and two-browser checks prove it.
- The next table or reconnect test can be written from test-plan §6.2 and §6.3 alone.
