---
change_id: testing-time-driven-endings
title: Time-driven match endings tests (test-plan Phase 3)
status: archived
created: 2026-12-04
updated: 2026-12-05
archived_at: 2026-12-05T10:17:52Z
---

## Notes

Open a change folder for rollout Phase 3 of context/foundation/test-plan.md: "Time-driven endings".
Risks covered: #4 (time-driven endings go wrong: the turn deadline, abandonment after 3 consecutive timeouts, or resign makes the wrong side lose, or does not end the match for both players). Test types planned: backend integration with a controllable clock.
Risk response intent:
- #4: prove that at the deadline the turn ends for both players, on the 3rd consecutive timeout the right side loses and both are told why, and resign works on either turn and ends the match for both; challenge "real time has to pass to test this"; avoid wall-clock waits or sleeps and checking only one side's notification.
Context needed for research: the time source and deadline sweep, the timeout counter and its reset, how endings are pushed to both members.
Context from Phase 1 (archived testing-pvp-sync-contract): a STOMP two-session integration harness exists and can observe both players' pushes.
