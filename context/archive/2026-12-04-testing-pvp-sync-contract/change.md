---
change_id: testing-pvp-sync-contract
title: Testing pvp sync contract
status: archived
created: 2026-12-04
updated: 2026-12-04
archived_at: 2026-12-04T13:14:39Z
---

## Notes

<!-- Free-form notes for this change: links, ad-hoc context, decisions that don't belong in research/frame/plan. -->

- **Follow-up: turn clock drifts in a background tab (found in the Phase 4 manual check, 2026-12-04).** The SPA countdown (`frontend/src/app/match-table/match-table.ts`, `updateCountdown`) decrements `secondsLeft` once per `setInterval` tick, so browser timer throttling in a hidden tab leaves it showing more time than the server has. It also restarts from `timeLimitSeconds + bonusSeconds` when the SPA applies the turn, not when the server started it, so the two players' clocks can differ slightly. The server deadline is unaffected (the turn still ends on time); only the display is wrong. Out of scope here (no SPA change, no deadline in `TurnView`). Options: anchor the countdown to a wall-clock end time and recompute on `visibilitychange` (SPA-only, fixes the drift), or send the remaining time / deadline in `TurnView` (API change, exact sync). Open its own change.
