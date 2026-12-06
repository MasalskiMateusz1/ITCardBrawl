<!-- PLAN-REVIEW-REPORT -->
# Plan Review: Deck Builder Implementation Plan

- **Plan**: context/changes/deck-builder/plan.md
- **Mode**: Deep
- **Date**: 2026-12-06
- **Verdict**: SOUND (after triage; before: SOUND with 2 warnings)
- **Findings**: 0 critical, 2 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | PASS |
| Lean Execution | PASS |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | PASS |

## Grounding
6/6 paths ✓, 8/8 symbols ✓, brief↔plan ✓, Progress↔Phase ✓. Codebase checks confirmed: the Docker build skips tests (`Dockerfile:22`), the CI `test` job has Docker, test players use UUID names (shared DB stays isolated), `MatchFactory` does not depend on 30-card decks, and the plan's list of callers is complete (incl. the computer rematch `rematch.ts:86` and `StartMatchRequest` reused by `RematchController`).

## Findings

### F1 — Concurrent first seeding has nothing to lock

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Blind Spots
- **Location**: Critical Implementation Details; Phase 2 §3 (DeckService.list)
- **Detail**: Writes serialize via `SELECT … FOR UPDATE` on `deck_owners`, but seeding creates that row, so a player's first request has nothing to lock. Two parallel first `GET /api/decks` calls (two tabs, or several screens during the Phase 3 bridge) cause a PK violation (500) or 4 starter decks.
- **Fix**: `INSERT INTO deck_owners … ON CONFLICT (player_key) DO NOTHING`, then `SELECT … FOR UPDATE`. Only the transaction whose insert affected 1 row creates the starter decks. Add a 2-thread service test.
  - Strength: Each player gets exactly one seed, with no new tables.
  - Tradeoff: One native query.
  - Confidence: HIGH — standard PostgreSQL idiom.
  - Blind spot: The race is hard to prove in MockMvc; a service test is enough.
- **Decision**: FIXED

### F2 — Hikari limit's location is unclear; test connections near the cap

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 1 §3–§4
- **Detail**: About 11 cached Spring test contexts × the default Hikari pool of 10 ≈ 110 connections against one Testcontainers Postgres with `max_connections=100`. The pool cap appeared only under Production.
- **Fix**: `spring.datasource.hikari.maximum-pool-size=5` in the main `application.properties` (tests inherit it).
- **Decision**: FIXED

### F3 — `smallint copies` vs Hibernate `validate`

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 1 §2, Phase 2 §2
- **Detail**: With `ddl-auto=validate`, an `int`/`Integer` field on a `smallint` column fails ("found [int2], but expecting [integer]").
- **Fix**: Map `copies` to a `short` field.
- **Decision**: FIXED

### F4 — Server memory budget has no numbers

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 1 §4, criterion 1.5
- **Detail**: There was no JVM heap cap and no Postgres `mem_limit` value, and the plan assumed a 1 GB server.
- **Fix**: Set concrete limits and a threshold.
- **Decision**: DISMISSED — the server has 32 GB RAM. The 1 GB tuning (`mem_limit`, `shared_buffers=64MB`, `max_connections=20`) was removed from the plan and the brief; Postgres runs with default settings.

### F5 — `db.env` must exist before the Phase 1 merge

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Phase 1 §4
- **Detail**: A push to `main` deploys automatically, and the new `preflight()` fails without `db.env`. The prerequisite appeared only in the brief.
- **Fix**: Add a step to Phase 1 §4: create `db.env` and add `SPRING_DATASOURCE_*` to `app.env` on the server before merging.
- **Decision**: FIXED

### F6 — Two open choices: persistence package and error mapping

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Phase 2 §2/§4, Phase 3 §3
- **Detail**: The plan said "`game/deck/` or `deck/`" and "error views". Four controllers (Deck, Match, Invite, Rematch) will map `DECK_NOT_FOUND`/`DECK_INVALID`.
- **Fix**: Use the `game/deck/` package, one `DeckErrorView(code, message, problems)` and one `@RestControllerAdvice` (`DeckExceptionHandler`).
- **Decision**: FIXED
