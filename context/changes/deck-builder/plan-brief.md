# Deck Builder — Plan Brief

> Full plan: `context/changes/deck-builder/plan.md`
> Research: `context/changes/deck-builder/research.md`

## What & Why

Players build, edit and delete their own decks, stored in PostgreSQL, and play every match (vs computer and PvP) with
one of them. It turns a PRD Non-Goal into the app's first persistent, user-owned CRUD resource (needed for the
10xBuilder certification) and uses the per-card balance that was done in anticipation of a deck builder.

## Starting Point

Each of the 2 factions has one fixed 30-card deck in `factions.json`, validated at startup by `CardCatalog`. A match
is started by `factionId` only (`MatchFactory.shuffledDeck` is the single seam). There is no database at all.

## Desired End State

A signed-in player opens "My decks", finds the 2 starter decks seeded as their own, creates and edits decks in a
two-column editor (pool | deck) and deletes them. Every match start screen (new match, play a friend, join, rematch)
shows the player's deck list; picking a deck starts the action. Decks survive deploys in a `postgres:19` container.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| PRD Non-Goal | Deck building moves into scope | Certification needs a persistent user-owned CRUD resource | Research |
| Storage | PostgreSQL 19 in a container (dev compose, Testcontainers, prod compose) | First persistence; `pvp-stats` builds on it | Research / Plan |
| Deck rules | Today's catalog rules: 30 cards, 1–2 copies, faction + neutral pool | No new balance surface | Research |
| Where decks are used | Vs computer and PvP (invite, join, rematch); not tutorial, not the computer side | Full feature for players; tutorial is scripted | Research |
| Match start UX | Deck list directly, deck implies faction | One step, consistent everywhere | Research |
| Starter decks | Seeded once as the player's own editable decks | One kind of deck everywhere | Plan |
| Seeding / empty | Seed on first list; last deck cannot be deleted | A player always has a playable deck | Plan |
| Editor | Two columns: pool and deck | Classic deck-builder feel | Plan |
| Limits | 20 decks, name 1–40 chars, unique per player (case-insensitive) | Bounded storage, unambiguous list | Plan |
| Stale decks | Flagged invalid, cannot start a match, fixable in editor | Never play an illegal deck, never change data silently | Plan |
| PvP deck timing | Snapshot at pick (invite/offer) | No locking, pending invite never becomes illegal | Plan |
| Deck pick on PvP screens | Same deck list component everywhere, incl. rematch | One component, one mental model | Plan |
| Test DB wiring | `jdbc:tc:postgresql:19` in test properties | No per-class edits | Plan |
| Tests | Risk #7 in test-plan + MockMvc on Postgres (2 players) + 1 Playwright flow | Maps to the certification's risk-driven test requirement | Plan |

## Scope

**In scope:** Postgres foundation (dev/test/CI/prod), `DeckRules` extraction, `/api/decks` CRUD + card pool,
seeding, limits, validity flag, `deckId` on all four match-start endpoints with snapshots, My decks list + editor,
shared deck list on 4 screens, PRD/roadmap/tech-stack/test-plan updates, e2e flow and screenshots.

**Out of scope:** collections/unlocks/new cards, extra deck rules or balance gates for custom decks, custom decks for
the computer or tutorial, players table/leaderboard (`pvp-stats`), persisting matches/invites, drafts, real-backend
e2e, automated backups.

## Architecture / Approach

`DeckController` → `DeckService` (JPA, transactional, per-player row lock for seeding/limits) → `DeckRules` (pure
Java, shared with `CardCatalog`). Match controllers resolve `deckId` → immutable `ChosenDeck` snapshot via
`DeckService.choose`; `MatchService`/`InviteService`/`RematchService`/`MatchFactory` take `ChosenDeck` and never touch
the DB. The SPA mirrors the API with `DeckService` and a shared `ui/deck-list`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Postgres foundation | DB in dev/tests/CI/prod, V1 schema, docs | PG 19 is brand new (Flyway support) |
| 2. Deck rules + CRUD API | `/api/decks`, seeding, limits, validity, 2-player tests | Check-then-act races on limits/last deck |
| 3. Decks in matches | `deckId` everywhere, snapshots, minimal SPA bridge | Wide signature change across services and tests |
| 4. SPA deck screens | My decks list + two-column editor | Editor UX and i18n surface |
| 5. Deck pick + verification | Deck list on 4 screens, risk #7, e2e flow, baselines | Many screenshot baselines change |

**Prerequisites:** Docker running locally and in CI; a `db.env` on the server before the Phase 1 deploy.
**Estimated effort:** ~5–7 sessions, one per phase plus baseline/deploy fixes; fits before the 2027-01-10 deadline.

## Open Risks & Assumptions

- PostgreSQL 19 (released 2026-11-19) may need a newer Flyway than the Boot BOM; fallback is `postgres:18` everywhere.
- Custom decks are not balance-gated; cheap aggro decks may amplify the first-player edge (accepted).

## Success Criteria (Summary)

- A player can create, list, edit and delete their own decks, and only theirs, with server-side rule validation.
- Every match start uses a deck picked from the player's list, in PvP too, and decks survive deploys.
- Risk #7 is in the test plan and covered by backend tests on real Postgres and one Playwright user flow.
