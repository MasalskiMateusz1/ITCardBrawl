---
change_id: testing-table-playback-queueing
title: Match-table playback, queueing and reconnect tests (test-plan Phase 2)
status: implementing
created: 2026-12-04
updated: 2026-12-04
archived_at: null
---

## Notes

Open a change folder for rollout Phase 2 of context/foundation/test-plan.md: "Table playback and queueing".
Risks covered: #2 (match-table playback or queueing breaks: a view arriving during a replay or FX is lost, applied out of order, or leaves the table stuck busy), #5 (reconnect leaves a stale or stuck board without a page reload). Test types planned: SPA component + transport specs; one e2e.
Risk response intent:
- #2: prove every view that arrives during a playback or FX is shown after it, in arrival order, exactly once, and the table always returns to a usable state; challenge "a green playback test means queued views are handled"; avoid asserting internal signals or call counts instead of rendered state.
- #5: prove that after a dropped socket the table resyncs to the server state with no reload, and a stale answer cannot overwrite the newer view; challenge "the mocked socket in e2e proves reconnect works"; avoid mocking the resync itself.
Context from Phase 1 (archived testing-pvp-sync-contract): the server now publishes each match's pushes in commit order (entry version guard), so the SPA should never receive an older push after a newer one over the socket; HTTP answers are not version-ordered. Known follow-up, out of this phase's scope unless research says otherwise: the SPA turn clock drifts in a background tab.
