# PvP Sync Contract (test-plan Phase 1) Implementation Plan

## Overview

Backend tests that prove two PvP players always see the same match from their own side, that no view leaks the other side's hand or deck, and that out-of-turn, foreign-card and cross-match moves are rejected without changing anything. They cover risks #1 and #3 of `context/foundation/test-plan.md`. The same change fixes the move-vs-sweep publish race, which a new deterministic test is expected to expose: today the waiting player's *last* push can be older than the stored state (a freeze, risk #1).

## Current State Analysis

- **One move becomes two pushes.**
  - A STOMP move commits through `MatchStore`'s CAS (`MatchService.java:187-238`, `MatchStore.java:245-259`).
  - Then `MatchUpdates.moved` renders one view per member and pushes it to `/user/queue/match` (`MatchUpdates.java:46-56, 82-86`).
  - The mover's push carries the `requestId`; the other member's push carries `null`.
- **Viewer, match and side come from the principal**, not from the payload.
  - Any `matchId` other than the sender's current match gives STALE (`MatchService.java:214-216`).
  - A foreign card id is rejected by the engine's own-side lookup (`MatchEngine.java:318-324, 389-394`).
  - Not your turn gives REJECTED (`MatchEngine.java:29-31`).
- **The opponent part of a view holds only counts** for the opponent's hand and deck (`MatchView.java:196-210`). The domain log holds everything; masking happens only in the renderer.
- **The existing tests are partial.** `PvpMessagingTests` is a channel-level harness with the real inbound channel, `MatchUpdates`, `StompMatchPublisher` and simple broker, and no socket (`PvpMessagingTests.java:67-451`). For one move it proves:
  - both members get a push
  - none of the mover's hand ids appear in the other member's view

  It does not compare board, HP, turn or timer between the two views, does not check deck ids, does not check that state is unchanged after a rejection, and does not try a real foreign PvP match. The STOMP client helper is copied in `MatchMessagingTests.java:330-431` and `PvpMessagingTests.java:379-451`.
- **Decks are random.** `GameConfig.gameRandom()` is a `SecureRandom` (`GameConfig.java:23-26`). It is consumed only by `MatchFactory` and `ComputerOpponent`. `InviteService` has its own `SecureRandom` (`InviteService.java:34`).
- **The publish race.**
  - Pushes run after the CAS, outside any lock: the move thread at `MatchMessageController.java:147`, the sweeper thread at `MatchService.java:291` via `TurnTimedOut` → `MatchUpdates.timedOut`.
  - The simple broker runs without `setPreservePublishOrder(true)` (`WebSocketConfig.java:37-41`).
  - Views have no version (`MatchView.java:40-42`).

## Desired End State

`./mvnw -B verify` runs a new `PvpSyncContractTests` that holds this contract:

- **Agreement.** After every push pair, both members' views agree with each other and with the stored `Match`, side by side: HP, budget, deck/hand/graveyard counts, board ids and damage, turn number, active side, time limit, bonus, and the store deadline. This holds over a scripted sequence, a seeded random walk to the end of the match, a sweep timeout, and a second open tab of one player.
- **No leaks.** No view contains any hand or deck instance id that the stored `Match` holds for the other side.
- **Rejections change nothing.** Out of turn, the opponent's card ids, a real foreign PvP match id and a stale turn are each rejected with the right code. The stored entry stays equal, and no member receives a stray push.
- **Ordering.** When a move and a sweep commit back to back and their publishes interleave, each member's last received view equals the latest stored state, and the mover still gets its `requestId`.

The channel-level client is one shared test helper. `context/foundation/test-plan.md` §6.1 describes how to add the next two-player test.

### Key Discoveries:

- `MatchUpdates.publish` renders `outcome.seenBy(side)` with the same renderer. So an agreement check must use the stored `Match` as the oracle, never the renderer (`MatchUpdates.java:82-86`).
- A move into an expired turn stores the automatic end of turn before the `matchId`/turn checks (`MatchService.java:204-212`). The rejection tests must keep the `MutableClock` inside the deadline.
- `MatchStore.update` with a lambda that returns `current` unchanged writes nothing new: `expire` returns `current` when nothing expired (`MatchService.java:280-283`). The version bump must therefore apply only when `next != current`.
- Rematch offer changes re-publish the same finished entry with a different rematch state (`MatchUpdates.java:70-73`, `RematchService.java:153-157`). The ordering guard must drop only strictly older versions, never equal ones.
- `MatchOutcome` has three construction sites (`grep "new MatchOutcome("`), so adding a component is contained.

## What We're NOT Doing

- No real-socket test (RANDOM_PORT, `WebSocketStompClient`, a test-only login seam). The handshake and CSRF stay covered by the existing `MatchMessagingTests` handshake tests and the e2e suite.
- No absolute deadline or remaining time in `TurnView`. Deadline agreement is asserted from view fields plus the store.
- No SPA change. The SPA's playback, queueing and resync stay with test-plan Phase 2. The fix makes the server stop sending an older view after a newer one; the SPA needs no new handling.
- No change to the time-driven endings themselves (abandonment, resign rules). That is Phase 3, which inherits a note from this change.
- No fix for a bug these tests find, unless the fix is local: a few lines in view, service or update code, with no API change. Anything larger is recorded in `change.md` Notes and opens its own change.
- No change to `MatchMessagingTests` behaviour. It only switches to the shared client.

## Implementation Approach

1. Extract the harness and make decks reproducible first, so all later tests share one client and can replay a failing seed.
2. Add the positive contract (agreement plus no leaks) and the negative contract (rejections), each with its own store-based oracle.
3. Write the race test before the fix, confirm it is red, then add an entry version and per-match ordered publishing so it turns green.
4. Record the pattern in the test plan.

## Critical Implementation Details

- **Timing & lifecycle (race test).** Gate the move thread between its commit and its publish, then run the sweep on the test thread. Do this with a `@MockitoSpyBean` on `MatchUpdates` whose `moved(...)` waits on a latch and then calls the real method.
  - A `@Primary` subclass would register the `@EventListener`s twice.
  - A gate inside `MatchPublisher` would hold the new per-match lock and deadlock the sweep.
  - The inbound channel runs handlers on its own pool, so the move is already off the test thread.
- **State sequencing (version guard).** Within the per-match lock, compare the outcome's version with the last version published to *that player*.
  - Strictly older, and it is the mover's push: render the current stored state for the mover, keep the `requestId`, and send it.
  - Strictly older, and it is not the mover's push: drop it.
  - Equal or newer: publish as today, and record the version.
  - Prune a match's bookkeeping when the match leaves the store, so the map does not grow without bound.

## Phase 1: Shared harness + seeded decks

### Overview

One channel-level STOMP test client for every messaging test, plus a reseedable random source, so later phases share setup and can reproduce a failing deal. No behaviour change.

### Changes Required:

#### 1. Channel-level STOMP client

**File**: `src/test/java/com/example/itcardbrawl/api/ChannelStompClient.java` (new, package-private, test sources)

**Intent**: Lift the copied client out of `PvpMessagingTests`/`MatchMessagingTests` into one helper:
- CONNECT with a `PlayerAuthenticationToken` principal, the session CSRF token and the `X-XSRF-TOKEN` header
- publish `SessionConnectedEvent`
- subscribe
- send with a language header
- capture from `clientOutboundChannel` by session and original destination, with a bounded poll

**Contract**: Built from the `clientInboundChannel`/`clientOutboundChannel` beans and the event publisher. Operations:
- `connect(player key parts, display name)`
- `subscribe(destination)`
- `send(destination, json, language)`
- `payload(destination)`: next message, failing after a timeout
- `payloads(destination)`: everything received so far
- `nothingReceived(destination)`

Several clients may share one player key (two tabs).

#### 2. Switch the existing messaging tests

**File**: `src/test/java/com/example/itcardbrawl/api/PvpMessagingTests.java`, `src/test/java/com/example/itcardbrawl/api/MatchMessagingTests.java`

**Intent**: Replace the nested client copies with `ChannelStompClient`. Keep every test method and assertion as is.

**Contract**: Same test method names and count. The nested `Client` classes are removed.

#### 3. Reseedable random source

**File**: `src/test/java/com/example/itcardbrawl/game/SeededRandom.java` (new, public so `api` tests can use it)

**Intent**: A `RandomGenerator` that delegates to a seeded generator and that a test can `reseed(long)`. Registered as `@Primary` only in the new test class's `@TestConfiguration`, so `MatchFactory` deals reproducible decks and starting sides.

**Contract**: Implements `RandomGenerator`. `reseed(long seed)`, `seed()`. Thread-safe enough for this context: synchronized delegation, because `MatchFactory.start` is already synchronized and the computer does not run in PvP.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- The `MatchMessagingTests` and `PvpMessagingTests` test counts are unchanged versus `main` (Surefire report)
- No nested STOMP client class remains in those two files: `grep -n "class Client" src/test/java/com/example/itcardbrawl/api/*MessagingTests.java` returns nothing

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 2.

---

## Phase 2: Sync and leak contract

### Overview

The positive contract. After every push pair, both views agree with each other and with the store, and neither view contains the other side's hidden ids.

### Changes Required:

#### 1. Contract test class

**File**: `src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java` (new)

**Intent**: A `@SpringBootTest` with its own `@TestConfiguration`:
- `@Primary MutableClock`
- `@Primary SeededRandom`

Two `ChannelStompClient`s, with the match started through `matchService.startPvp`. Every assertion description is in Polish (repo rule). Every failure message includes the seed.

**Contract**: Uses `MatchStore` as the only oracle. It never calls `MatchViewRenderer` or `MatchView.of` to compute expected values.

#### 2. Agreement check

**File**: `PvpSyncContractTests.java` (private helper)

**Intent**: Given the host's and the guest's latest pushes and `store.find(matchId)`, map each view's `player`/`opponent` to absolute sides (host's `player` = `PLAYER`; guest's `player` = `OPPONENT`). Assert both views agree with the stored `Match` per absolute side on:
- HP
- budget current/max
- hand count (from the owner's `player.hand` size and the other view's `opponent.handCount`)
- deck count
- graveyard count
- board instance ids in order, with damage

Turn fields:
- `turn.number` is equal on both views.
- `turn.active` is mirrored.
- `timeLimitSeconds` and `bonusSeconds` are equal on both views and match the store's bonus.
- The store's `turnDeadline` equals the turn's start instant on the `MutableClock` + `TURN_LIMIT` + bonus. The clock does not move during a walk, so the start instant is `clock.instant()` at the turn change.

**Contract**: Fails with the field name, both values and the seed.

#### 3. Leak check

**File**: `PvpSyncContractTests.java` (private helper)

**Intent**: For each view, collect every `$..instanceId` and assert none is in the other side's hidden set, which is the stored `Match` hand ∪ deck instance ids for that side at the time of the push.

**Contract**: The hidden set comes from the store after the push pair has arrived. In the walk no third actor changes the state, so the store equals the pushed state.

#### 4. Scenarios

**File**: `PvpSyncContractTests.java`

**Intent**: Five tests:
- **Scripted.** A fixed seed giving a known deal. Both sides play a card, play an event if one is in hand, attack a character and the hero, and end the turn, with agreement and leak checks after each push pair. Then resign and check both get the ended state.
- **Random walk.** A seeded legal-move walk over STOMP for both sides, picking from `engine.legalMoves` on the stored state, with both checks after every push pair, to the end of the match or a move cap. Run several seeds: 3 fixed seeds as parameterized cases.
- **Sweep timeout.** Advance the `MutableClock` past the deadline and call `sweeper.sweep()`. Both get a push and both checks pass on the timed-out state.
- **Two tabs.** A second `ChannelStompClient` for the waiting player. After the opponent's move, both of that player's sessions receive the same push, and both checks pass.
- **Bug policy.** If a check finds a real defect, fix it here only when the fix is local, with the test as proof. Otherwise record it in `change.md` Notes, mark that case `@Disabled("<reason, follow-up change id>")`, and open a follow-up change.

**Contract**: Test method names describe the scenario. The parameterized walk shows the seed in its display name.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- The new class runs alone: `./mvnw -B test -Dtest=PvpSyncContractTests`
- A deliberate break is caught by the agreement check. Temporarily render `OpponentView` from the viewer's own side; the class fails. Revert.
- A deliberate break is caught by the leak check. Temporarily add the other side's first deck card id to `OpponentView`; the class fails. Revert.

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 3.

---

## Phase 3: Rejected moves change nothing

### Overview

The negative contract: a bad move gets the right code, the stored entry stays equal, and no one receives a push.

### Changes Required:

#### 1. Rejection scenarios

**File**: `src/test/java/com/example/itcardbrawl/api/PvpSyncContractTests.java`

**Intent**: For each case, snapshot `store.find(matchId)` and send the bad move with the clock inside the deadline. Assert:
- the sender's `/user/queue/errors` code and echoed `requestId`
- the stored entry is `equals` to the snapshot

Then send a **sentinel**: a valid end turn by the active player. Each member's next `/user/queue/match` message must be the sentinel's push, which proves no stray push came first. The cases:
- **Out of turn.** The waiting player sends end turn with the current turn number → `REJECTED`.
- **Opponent's card ids.** The active player plays a card id from the other side's hand, and attacks with an id from the other side's board → `REJECTED` for both.
- **Foreign real match.** A second PvP match between two other players. The active player of match 1 sends a move with match 2's id and match 2's turn number → `STALE`. Both stored entries stay equal, and match 2's members receive nothing (their own sentinel is first).
- **Stale turn.** The active player sends the previous turn number → `STALE`.

**Contract**: The expected codes are `MatchError.REJECTED` and `MatchError.STALE`. The board in the opponent's-ids case comes from the seeded deal or a `store.update` that places a character on the other side.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- A deliberate break is caught. Temporarily drop the `matchId` check in `MatchService.move`; the foreign-match case fails. Revert.

**Implementation Note**: After automated verification passes, pause for human confirmation before Phase 4.

---

## Phase 4: Ordered publishing (race test + fix)

### Overview

Prove the move-vs-sweep desync with a deterministic interleaving, then make publishing follow commit order per match.

### Changes Required:

#### 1. Race test (written first, must be red)

**File**: `src/test/java/com/example/itcardbrawl/api/PvpPublishOrderTests.java` (new; its own context because of the spy)

**Intent**:
1. A `@MockitoSpyBean MatchUpdates` whose `moved(...)` waits on a latch and then calls the real method.
2. The active player plays a card. The move commits and its thread blocks before publishing.
3. The test advances the `MutableClock` past the new deadline and calls `sweeper.sweep()`, which commits and publishes the timeout.
4. Release the latch.

Assert:
- Each member's **last** received `/user/queue/match` view matches the stored state: the turn has passed and the active side flipped, checked against `store.find`.
- The mover received a push carrying its `requestId`.

**Contract**: Wait on the gate with a timeout, so a regression cannot hang the build. Before the fix the first assertion fails for the waiting player: their last view is the pre-timeout one.

#### 2. Entry version

**File**: `src/main/java/com/example/itcardbrawl/game/MatchStore.java`

**Intent**: Give each stored entry a monotonic version, so that publishers can order outcomes by commit.

**Contract**:
- `Entry` gains `long version`.
- `Entry.of` starts at 0, and the `with*` copies keep it.
- `update` stores `next` with `current.version() + 1` only when `next != current`.

`ConcurrentHashMap.replace` semantics are unchanged, since record equality now includes the version.

#### 3. Outcome carries the version

**File**: `src/main/java/com/example/itcardbrawl/game/MatchOutcome.java`, `src/main/java/com/example/itcardbrawl/game/MatchService.java`

**Intent**: Each outcome built from an entry records that entry's version, and `seenBy` keeps it.

**Contract**: `MatchOutcome` gains `long version`, set at its 3 construction sites.

#### 4. Ordered, per-match publishing

**File**: `src/main/java/com/example/itcardbrawl/api/MatchUpdates.java`

**Intent**:
- `moved` and `changed` publish under a per-match lock.
- Each push is checked against the last version published to that player, as described in Critical Implementation Details: an outdated mover push sends the current state with the `requestId`, an outdated non-mover push is dropped, and equal versions publish.
- Bookkeeping is pruned when the match is gone from the store.
- Update the class javadoc.

**Contract**: The public method signatures are unchanged. A service read for "the current outcome of match M seen by side S, without lazy timeout side effects" is added to `MatchService` if none exists.

#### 5. Broker publish order

**File**: `src/main/java/com/example/itcardbrawl/config/WebSocketConfig.java`

**Intent**: Keep pushes to one session in publish order through the outbound thread pool.

**Contract**: `registry.setPreservePublishOrder(true)` in `configureMessageBroker`.

### Success Criteria:

#### Automated Verification:

- The race test was red before the fix. Record the failing assertion in the phase commit body.
- Backend tests pass: `./mvnw -B verify`
- The race test is stable: `./mvnw -B test -Dtest=PvpPublishOrderTests` passes 10 runs in a row (`-Dsurefire.rerunFailingTestsCount=0` with a loop)

#### Manual Verification:

- Two browsers, one PvP match (`./mvnw spring-boot:run` + `npm start`). Play a card about 1 s before the deadline and let the turn time out. Both tables end on the opponent's turn with matching HP and board, without a page reload.

**Implementation Note**: After automated verification passes, pause for human confirmation of the manual check before Phase 5.

---

## Phase 5: Document the pattern

### Overview

Make the next two-player test cheap to write, and hand the remaining time-race questions to Phase 3 of the test plan.

### Changes Required:

#### 1. Test-plan cookbook

**File**: `context/foundation/test-plan.md`

**Intent**: Fill in §6.1 with the patterns this change established:
- `ChannelStompClient`
- `SeededRandom`
- the store-as-oracle agreement and leak checks
- the sentinel push for "no stray push"
- the spy gate for interleavings

Append a 2–3 line §6.6 note: what was surprising, plus the version guard and what Phase 3 inherits (the sweep race is now covered at publish level, while endings are not).

**Contract**: Edit only §6.1 and §6.6. §1–§5 stay frozen.

### Success Criteria:

#### Automated Verification:

- §6.1 no longer reads "TBD": `grep -n "TBD — see §3 Phase 1" context/foundation/test-plan.md` returns nothing

#### Manual Verification:

- A reader can follow §6.1 alone to add a new two-player rejection test

---

## Testing Strategy

### Unit Tests:

- `MatchStoreTests`: the version increments on a real change and stays the same when the lambda returns `current`. Add it in Phase 4.

### Integration Tests:

- `PvpSyncContractTests`: agreement and leak checks over the scripted sequence, 3 seeded walks, the sweep, two tabs, and the four rejection cases.
- `PvpPublishOrderTests`: the move-vs-sweep interleaving.
- The existing `PvpMessagingTests` and `MatchMessagingTests` stay green on the shared client.

### Manual Testing Steps:

1. Two browsers, one PvP match. Play a card about 1 s before the deadline and let it time out. Both tables agree without a reload.

## Performance Considerations

The per-match lock in `MatchUpdates` covers only render and publish for one match. Different matches never contend. A full random walk adds seconds to `verify`, so cap it with a move limit.

## Migration Notes

None. State is in memory, and the version starts at 0 for new entries. Coordinate with `pvp-stats`:
- Its planned store hook after the CAS should read the stamped `next` entry.
- Its "exactly once" reasoning (`changes/pvp-stats/research.md:96-100`) still holds, and gets stronger because each committed entry now has a unique version.

## References

- Research: `context/changes/testing-pvp-sync-contract/research.md`
- Test plan: `context/foundation/test-plan.md` §2 risks #1/#3, §3 Phase 1
- Existing harness: `src/test/java/com/example/itcardbrawl/api/PvpMessagingTests.java:67-451`
- Push path: `src/main/java/com/example/itcardbrawl/api/MatchUpdates.java:46-86`
- Archived PvP decisions: `context/archive/2026-12-03-pvp/plan.md:126-132, 186-213`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Shared harness + seeded decks

#### Automated

- [x] 1.1 Backend tests pass: `./mvnw -B verify` — 4be31a7
- [x] 1.2 The `MatchMessagingTests` and `PvpMessagingTests` test counts are unchanged versus `main` — 4be31a7
- [x] 1.3 No nested STOMP client class remains in the two messaging test files — 4be31a7

### Phase 2: Sync and leak contract

#### Automated

- [x] 2.1 Backend tests pass: `./mvnw -B verify` — cdcd4c5
- [x] 2.2 The new class runs alone: `./mvnw -B test -Dtest=PvpSyncContractTests` — cdcd4c5
- [x] 2.3 A deliberate break is caught by the agreement check — cdcd4c5
- [x] 2.4 A deliberate break is caught by the leak check — cdcd4c5

### Phase 3: Rejected moves change nothing

#### Automated

- [x] 3.1 Backend tests pass: `./mvnw -B verify` — 4bd3ab6
- [x] 3.2 A deliberate break is caught (foreign-match check removed) — 4bd3ab6

### Phase 4: Ordered publishing (race test + fix)

#### Automated

- [x] 4.1 The race test was red before the fix — adb1da1
- [x] 4.2 Backend tests pass: `./mvnw -B verify` — adb1da1
- [x] 4.3 The race test is stable over 10 runs in a row — adb1da1

#### Manual

- [x] 4.4 Two browsers: a card played just before the deadline, then a timeout, leaves both tables in agreement without a reload — adb1da1

### Phase 5: Document the pattern

#### Automated

- [x] 5.1 §6.1 no longer reads "TBD" — 4afa0ed

#### Manual

- [x] 5.2 A reader can follow §6.1 alone to add a new two-player rejection test — 4afa0ed
