<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Deck Builder Implementation Plan

- **Plan**: context/changes/deck-builder/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4, 5
- **Date**: 2026-12-06
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 6 observations

Automated gates at HEAD (7109b5d): `./mvnw -B verify` 702 tests green (1 skip: the designed empty case in `GeneratedCardRulesTests`); `npx ng test --watch=false` 39 files / 519 tests green; `npm run build` passes (initial-bundle budget warning, see F9); `npm run e2e:linux` 98 passed. Plan drift check: every planned item is present, none missing, no "What We're NOT Doing" boundary crossed. Extras (`MatchDecks` test helper, `DeckException` base with `DECK_NAME_INVALID`, `DeckList` `action`/`busyLabel` inputs, token additions/removals in `styles.css`) are harmless. Commit order was p1 → p4 → p2 → p3 → p5, so the intermediate p4 commit was not deployable on its own; the merged branch is unaffected. Manual Progress items are all ticked; 5.5 (production flow) cannot be evidenced from the diff and is taken on trust.

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | WARNING |
| Success Criteria | PASS |

## Findings

### F1 — Unique-name violation detected by message text

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/game/DeckService.java:227
- **Detail**: `flush()` maps `DataIntegrityViolationException` to 409 `DECK_NAME_TAKEN` only if `ex.getMessage().contains("decks_player_key_name_uq")`. The pre-check `existsByPlayerKeyAndNameIgnoreCase` compiles to `upper(name)=upper(?)` while the index is on `lower(name)`, so for some Unicode names (e.g. Kelvin sign K vs k) the index is the only guard, and a change in Spring/Hibernate message wording turns that 409 into a 500.
- **Fix**: Match on the cause: unwrap `org.hibernate.exception.ConstraintViolationException` and compare `getConstraintName()` with `NAME_INDEX`.
- **Decision**: FIXED — constraint name from Hibernate `ConstraintViolationException`; new test `nameOnlyTheUniqueIndexCatchesIsStillAConflict` (Kelvin sign) covers the index path

### F2 — GET /api/decks/{id} 404 has no DECK_NOT_FOUND body

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: src/main/java/com/example/itcardbrawl/api/DeckController.java:78
- **Detail**: `ResponseEntity.of(Optional)` returns an empty 404, while PUT/DELETE and the match-start endpoints return `DeckErrorView` with `code: DECK_NOT_FOUND`. The plan says errors carry a stable `code`; the SPA editor works only because it maps on status. The test checks status only.
- **Fix**: `decks.get(...).map(DeckView::of).orElseThrow(DeckNotFoundException::new)` and assert the `code` in `DeckControllerTests`.
- **Decision**: FIXED — GET throws `DeckNotFoundException` (body `DECK_NOT_FOUND`); `DeckControllerTests` asserts the code on both GET 404s

### F3 — Every deck-list read writes and locks; pool capped at 5 in production

- **Severity**: 💡 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/game/DeckService.java:82, src/main/resources/application.properties:19
- **Detail**: `list()` calls `claimOwner` every time (`INSERT … ON CONFLICT DO NOTHING` + `SELECT … FOR UPDATE`), so every lobby/new-match/play-friend/rematch screen does a write round-trip and serializes with that player's writes. The Hikari pool is 5 in production too (planned, motivated by the test containers). At today's load this is fine; it is the first thing to bite under concurrency.
- **Fix**: In `list()`, take a fast path when `owners.existsById(playerKey)` and skip the claim + lock (the read needs no lock once seeded); keep the pool at 5 as planned.
  - Strength: Removes the write and lock from the hottest deck endpoint without touching the seeding race logic.
  - Tradeoff: One more query on the very first call; two code paths in `list()`.
  - Confidence: MED — reads of a seeded player need no serialization; the parallel-seed test still guards the first call.
  - Blind spot: Not load-tested; real pool pressure on the server unmeasured.
- **Decision**: FIXED — `list()` claims/locks/seeds only when `owners.existsById` is false; pool stays 5

### F4 — Deck list stays stale after DECK_NOT_FOUND / DECK_INVALID

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/new-match/new-match.ts:93 (same branch in play-friend.ts, join-match.ts, match-table/rematch/rematch.ts)
- **Detail**: After a 404/409 deck error the screens show "deck unavailable" but keep the old list, so the deleted/invalid deck stays clickable and fails again.
- **Fix**: Reload `deckService.list()` in the `deckUnavailable` branch (rematch: bump its retry signal).
- **Decision**: FIXED — quiet `refreshDecks()` after a deck error on new-match, play-friend, join-match and rematch (notice kept, failed reload keeps the old list); notice text drops "refresh the page"; each spec asserts the reload

### F5 — No upper bound on the request's cards list

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/api/DeckController.java:99
- **Detail**: A signed-in client can POST/PUT a huge list of distinct unknown card ids; each becomes an `UNKNOWN_CARD` problem echoed back in the 400 body.
- **Fix**: Reject early (400 `WRONG_SIZE`) when `cards.size() > MatchRules.DECK_SIZE`, before running `DeckRules.check`.
- **Decision**: FIXED — `DeckRules.check` answers only `WRONG_SIZE` (+ `UNKNOWN_FACTION`) for more than `DECK_SIZE` entries; `DeckRulesTests.moreEntriesThanCardsAreOnlyTheWrongSize`

### F6 — Deck names accept invisible and control characters

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/main/java/com/example/itcardbrawl/game/DeckService.java:208
- **Detail**: `validName` strips whitespace but keeps U+200B, `\n` and other control/format characters, so a name can look blank or two names can look identical. No XSS (Angular escapes).
- **Fix**: Reject names containing `Character.isISOControl` or `Character.getType == FORMAT` code points with `DECK_NAME_INVALID`.
- **Decision**: FIXED — `validName` rejects ISO-control/FORMAT code points (`DECK_NAME_INVALID`); server and SPA messages mention invisible characters; `blankTooLongOrInvisibleNameIsRejected` covers U+200B and a line break

### F7 — Deploy preflight does not check datasource settings

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: deploy/deploy.sh:107
- **Detail**: `preflight()` checks that `db.env` exists but not that `POSTGRES_PASSWORD` (db.env) or `SPRING_DATASOURCE_URL` (app.env) are set; a gap surfaces only after the 90 s health wait and auto-rollback.
- **Fix**: Add `grep -q '^POSTGRES_PASSWORD=.'` / `'^SPRING_DATASOURCE_URL=.'` checks next to the existing `APP_DOMAIN` check.
- **Decision**: FIXED — `preflight()` greps `POSTGRES_PASSWORD=.` in db.env and `SPRING_DATASOURCE_URL=.` in app.env (checked against empty / complete / missing configs in a scratch dir)

### F8 — First global @RestControllerAdvice, convention undocumented

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/main/java/com/example/itcardbrawl/api/DeckExceptionHandler.java:16
- **Detail**: Until now errors were local `@ExceptionHandler`s returning `ErrorView(message)`; deck errors now go through a global advice returning `DeckErrorView(code, message, problems)`. The choice is sound (same mapping for four controllers) but undocumented, and the `InviteController` javadoc no longer lists its remaining 400 (player against themselves).
- **Fix**: Add a one-line note on coded errors via `DeckExceptionHandler` to AGENTS.md (or lessons.md) and refresh the `InviteController` javadoc.
- **Decision**: FIXED — API-errors line in AGENTS.md (Coding Style); InviteController javadoc lists the 400 guard again

### F9 — Initial bundle grew ~28 kB past the budget

- **Severity**: 💡 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: frontend/src/app/app.routes.ts:15-21
- **Detail**: The initial bundle is 547.30 kB (budget 500 kB); the tutorial-mode review recorded 518.93 kB. All routes, including the new `Decks` and `DeckEditor`, are eager.
- **Fix**: Follow-up: lazy-load the deck screens (`loadComponent`) and other non-lobby routes.
- **Decision**: FIXED — the three deck routes use `loadComponent`; initial bundle 547.30 → 523.83 kB (budget warning remains, 518.93 kB before this change); e2e:linux 98 passed
