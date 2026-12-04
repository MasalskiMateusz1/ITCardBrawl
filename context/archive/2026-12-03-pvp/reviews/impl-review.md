<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: PvP between two signed-in players

- **Plan**: context/changes/pvp/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5, 6, 7
- **Date**: 2026-12-03
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 5 warnings, 2 observations

## Verdicts

| Dimension | Verdict |
|---|---|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | WARNING |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

## Verification and coverage

Reviewed 668844c..2ebeebc, 146 changed files. All 50 Progress items are checked. Manual checks were accepted from the user's prior confirmations, including two-account production play and reconnect.

- Phase 1: membership, viewer-relative rendering and foundation docs. Phase 2: authenticated STOMP destinations, CSRF, decoded-path rule and route coverage.
- Phases 3–4: request correlation, queueing, REST resync, reconnect and removal of REST move endpoints. Phase 7 intentionally reintroduces HTTP assertions for match creation and rematch in the table spec at lines 3839–3840. Move tests still use the transport seam.
- Phases 5–6: invites, deadlines, resignation, abandonment, sign-in return URLs, private hands, localized UI and E2E. Phase 7: simultaneous offers, accept/cancel/leave and expiry. Lobby resume, player identity, surrender placement and closure on departure follow explicit user refinements.
- `mvn -B verify`: BUILD SUCCESS (installed Maven substituted for the Windows wrapper).
- `npx ng test --watch=false`: 336 passed across 27 test files.
- `npm run e2e:linux`: production build passed and 44 Playwright cases passed at two viewport sizes. Angular reported a nonblocking 33-byte component CSS budget overage.
- Findings below are based on source inspection. The automated reruns did not independently reproduce the timing issues or repeat the production checks.

## Findings

### F1 — A finished table can pull a player out of a newer match

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: src/main/java/com/example/itcardbrawl/game/RematchService.java:58
- **Detail**: If B starts a computer match before anyone offers a rematch, the old table stays in the store for A. The departure listener scans live offers only. A can subsequently offer on the old table and push its finished view to B. Accepting from a stale tab can replace B’s newer game.
- **Fix**: Require both players’ current match IDs to equal the finished ID when offering and accepting. Record departures independently of offers and test that B receives no stale push.
  - Strength: Protects both seats under the existing start lock.
  - Tradeoff: Invite creation also needs a departure signal.
  - Confidence: HIGH — Static trace, including MatchStore.save and started().
  - Blind spot: Multi-tab timing was not exercised live.
- **Decision**: FIXED locally. Creating or accepting a rematch requires both players to retain the finished match as current. Starting another match or opening an invite closes eligibility even before an offer exists. Two new integration tests cover those paths. `mvn -B verify` passed.

### F2 — A delayed resync can roll back a newer move

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH — architectural stakes; think carefully before deciding
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/match-table.ts:1469
- **Detail**: GET /current and unsolicited socket updates both emit a null requestId. A push can clear awaitingResync before the GET returns. An older response then passes the unequal-view check and restores an earlier board.
- **Fix**: Distinguish resync responses from pushes and give snapshots a freshness check at display time. Test both arrival orders, including queued playback and replacement matches.
  - Strength: Protects a player who moves while the other client reconnects.
  - Tradeoff: Ordering must cover REST, STOMP and queued views.
  - Confidence: HIGH — Both producers and the shared consumer were inspected.
  - Blind spot: Timing window was not measured.
- **Decision**: FIXED locally. HTTP snapshots are tagged at the transport boundary. An intervening push invalidates the outstanding snapshot and triggers a fresh read. Regression tests cover both delivery orders and queued playback. All 338 Angular tests passed.

### F3 — A player’s account email can appear as their public name

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/api/PlayerProfile.java:22
- **Detail**: When Google supplies no display name, profile construction can select email and ultimately the provider identifier. Invitation and opponent views expose that fallback to another account.
- **Fix**: Use a public name or login for opponent-facing profiles, with a localized generic fallback. Test missing profile names on invitations and the table.
  - Strength: Keeps account identifiers out of public match views.
  - Tradeoff: Public and self-profile naming may need separate handling.
  - Confidence: HIGH — The public fields and fallback chain are explicit.
  - Blind spot: Frequency in real provider responses is unknown.
- **Decision**: FIXED locally. Public profiles use a provider-supplied public name or login. Invites, opponent panels and rematch offers display Developer when the public name is missing, in both languages. Backend verification and all 340 Angular tests passed.

### F4 — Resuming mid-turn restarts the visible countdown

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: frontend/src/app/match-table/match-table.ts:1730
- **Detail**: The server keeps the deadline, but TurnView exposes the full limit and bonus. Reopening the table shortly before expiry can show almost a full turn while the server is about to end it.
- **Fix**: Send authoritative remaining time or a deadline and use it to initialize the countdown for both seats. Test a late reload with the injected clock.
  - Strength: Aligns the displayed clock with server enforcement.
  - Tradeoff: Presentation must still account for replay time.
  - Confidence: HIGH — The clock initialization and wire fields agree on the failure path.
  - Blind spot: Exact drift depends on when the viewer returns.
- **Decision**: FIXED locally. Both seats receive remaining playable milliseconds derived from the server deadline. Reload and resync use that time, accounting for time spent in the animation queue. Backend verification, 342 Angular tests and 44 Playwright cases passed.

### F5 — Rematch publication holds the shared match-start lock

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Architecture
- **Location**: src/main/java/com/example/itcardbrawl/game/RematchService.java:156
- **Detail**: Synchronous event delivery renders and publishes both players’ views while the shared monitor is held. An unrelated match start can wait for that work.
- **Fix**: Capture the committed transition under the lock and publish afterwards with ordering preserved.
  - Strength: Reduces contention between independent matches.
  - Tradeoff: Publication ordering must be coordinated with F2.
  - Confidence: HIGH — The listener runs inline under the default event configuration.
  - Blind spot: No load measurements were taken.
- **Decision**: FIXED locally. Rematch transitions enqueue immutable per-viewer snapshots under the match-start lock. A single worker renders and publishes them in order. A blocked-delivery regression verifies an unrelated match can start while an offer and its withdrawal reach the recipient in order. All 422 backend tests passed.

### F6 — The deadline sweep visits retained finished games

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/game/TurnDeadlineSweeper.java:41
- **Detail**: Every sweep copies all match IDs, including finished matches retained for players who never return. This follows the MVP design but makes recurring work grow with historical players.
- **Fix**: If usage grows, index active deadlines and remove entries when matches finish.
- **Decision**: FIXED locally. MatchStore updates a dedicated index alongside each committed entry write and removes evicted games. The sweeper reads only IDs with timed human turns. A lifecycle regression covers deadline changes, replacement and finished-match retention. Backend verification passed.

### F7 — Keyboard focus can leave surrender confirmation

- **Severity**: 🔍 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/match-table/board-overlay/board-overlay.ts:16
- **Detail**: The shared overlay permits Tab to reach background controls while the surrender confirmation remains open. Escape handling is scoped to the overlay.
- **Fix**: Give the surrender dialog modal focus containment and retain focus restoration on dismissal.
- **Decision**: PENDING
