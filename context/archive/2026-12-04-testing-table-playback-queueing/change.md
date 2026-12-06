---
change_id: testing-table-playback-queueing
title: Match-table playback, queueing and reconnect tests (test-plan Phase 2)
status: archived
created: 2026-12-04
updated: 2026-12-05
archived_at: 2026-12-05T10:44:11Z
---

## Notes

Open a change folder for rollout Phase 2 of context/foundation/test-plan.md: "Table playback and queueing".
Risks covered: #2 (match-table playback or queueing breaks: a view arriving during a replay or FX is lost, applied out of order, or leaves the table stuck busy), #5 (reconnect leaves a stale or stuck board without a page reload). Test types planned: SPA component + transport specs; one e2e.
Risk response intent:
- #2: prove every view that arrives during a playback or FX is shown after it, in arrival order, exactly once, and the table always returns to a usable state; challenge "a green playback test means queued views are handled"; avoid asserting internal signals or call counts instead of rendered state.
- #5: prove that after a dropped socket the table resyncs to the server state with no reload, and a stale answer cannot overwrite the newer view; challenge "the mocked socket in e2e proves reconnect works"; avoid mocking the resync itself.
Context from Phase 1 (archived testing-pvp-sync-contract): the server now publishes each match's pushes in commit order (entry version guard), so the SPA should never receive an older push after a newer one over the socket; HTTP answers are not version-ordered. Known follow-up, out of this phase's scope unless research says otherwise: the SPA turn clock drifts in a background tab.
F2 record: archived PvP finding F2 (`context/archive/2026-12-03-pvp/reviews/impl-review.md`, "A delayed resync can roll back a newer move") was marked "FIXED locally" without any code change; research found the race still open (red tests for races A/B/C). This change fixes it: every `MatchView` carries the server entry `version`, and the table ignores a strictly older view of the same match from any source (commits 7d3b6a2, dc605a2; reconnect path proven in 9a1fcb4).
Plan deviations (Phase 4, review F5; the phase blocks in plan.md are left as written): the heartbeat scheduler is a private `ThreadPoolTaskScheduler` inside `WebSocketConfig`, not a bean, because as the only `AsyncTaskExecutor` bean it took over Boot's STOMP channel executors; and "a CONNECT without the header stays at 0,0" is not asserted, because Spring 7 always puts the server's offer on CONNECT_ACK (sessions that send no heart-beat still negotiate none). Both are explained in 6bc28b3.
