# Time-driven match endings tests (test-plan Phase 3) — Plan Brief

> Full plan: `context/changes/testing-time-driven-endings/plan.md`
> Research: `context/changes/testing-time-driven-endings/research.md`

## What & Why

Risk #4 of the test plan: the turn deadline, abandonment after 3 consecutive timeouts, or resign could make the wrong
side lose or fail to end the match for both players. This change proves, without real time passing, that every
time-driven ending reaches both players with the right winner and reason.

## Starting Point

A replaceable game `Clock`, a `MutableClock` used by nine test classes and a sweep called by hand already exist, so
"real time has to pass" is not a constraint. Deadline expiry is tested for both players; abandonment is tested only
inside the service, and resign on the resigner's own PvP turn only in the engine. The Polish abandonment reason says
"bez ruchu" (without a move), which misdescribes the rule; the sweep visits every stored match despite archived
review F6 saying it was fixed.

## Desired End State

Tests show both players receiving `ABANDONED` / `RESIGNED`, the mirrored winner and their own sentence in their own
language; the counter rules, the three expiry paths, abandonment vs the computer and the deadline boundary are pinned
at service level. The Polish reason reads "czas tury minął 3 razy z rzędu". The sweep visits only matches with a
running timed turn. Test-plan §6.4 holds the recipe.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Counter reset rule | Keep: only End turn resets; fix the PL text instead | Matches PRD FR-009 and the archived PvP rule; the PL text was the outlier | Plan |
| Lazy expiry paths | All three at service level + one STOMP late-move case | Covers the distinct publication path without a REST+STOMP mix | Plan |
| F6 sweep claim | Fix now: `MatchStore.timedMatchIds()` + sweeper uses it | Small, makes an archived "FIXED" true | Plan |
| F4 / countdown drift | Record as known gap only | Separate SPA/API change | Plan |
| Deadline boundary | Service test: at deadline nothing, +1 ms ends | Catches an off-by-one cheaply | Plan |
| Abandon vs computer | Service-level test | Same rule, other mode, untested | Plan |
| Text oracle | Literal PL/EN sentences in tests, one player per language | Independent of the formatter under test | Plan |
| Single-timeout reason | Not added | A timed-out turn logs a plain `TurnEnded`; no feature in a test phase | Research |
| Time control | `MutableClock` + `sweep()` by hand, deadline read from the store | Existing pattern; avoids `FxTimings` as oracle | Research |

## Scope

**In scope:** PL reason text (backend + SPA); service tests for counter rules, three paths, vs computer, boundary;
STOMP tests for abandonment (sweep, late move) and own-turn resign with both sentences; F6 sweep filter; test-plan
§6.4, §4 and risk #4 wording.

**Out of scope:** changing the abandonment rule; a reason for single timeouts; F4 / countdown drift; real scheduler
test; REST resign; e2e or screenshot changes.

## Architecture / Approach

Service-level tests (`TurnDeadlineSweeperTests`, `MatchServiceTests`) own the timing rules; the two-session STOMP
harness (`PvpMessagingTests`) owns "both players are told". Each phase ends with a deliberate break that the new tests
must catch.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Polish abandonment reason | New PL sentence in log and overlay, specs updated | Missing a copy of the old text |
| 2. Service-level rules | Counter, three paths, vs computer, boundary tests | Finding a playable card/attack each turn |
| 3. Endings over STOMP | Both players get reason, winner, own sentence | Lazy-move ordering (STALE, then read) |
| 4. F6 sweep filter | `timedMatchIds()` + sweeper + tests | Hiding a match that still needs expiry |
| 5. Document | Test-plan §6.4 recipe, §4 row, risk #4 wording | — |

**Prerequisites:** Phase 2 change (testing-table-playback-queueing) committed; no other dependency.
**Estimated effort:** ~2 sessions across 5 small phases.

## Open Risks & Assumptions

- A host turn may have no affordable card or legal attack under some seeds; the play-does-not-reset test needs a
  deterministic deal (`SeededRandom`) or a turn where a play exists.
- The PL wording "czas tury minął 3 razy z rzędu" is a proposal; adjust in Phase 1 if you prefer other phrasing.

## Success Criteria (Summary)

- A broken publication, swapped winner, counter reset on play, or boundary off-by-one turns a test red.
- Polish players see a reason that matches the rule.
- `./mvnw -B verify` and the frontend gates stay green.
