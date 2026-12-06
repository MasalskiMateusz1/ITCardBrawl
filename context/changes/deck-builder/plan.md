# Deck Builder Implementation Plan

## Overview

A signed-in player owns decks stored in PostgreSQL 19: they list, create, edit and delete them, each deck validated
by the catalog's deck rules in Java. Every match start (vs computer, PvP invite, PvP join, rematch) begins from the
player's deck list. The two catalog starter decks are seeded once as the player's own editable decks. This replaces
the PRD Non-Goal "no deck building" and gives the app its first persistent, user-owned CRUD resource.

## Current State Analysis

- No persistence: `pom.xml` has no JPA/JDBC/Flyway; matches, invites and rematch offers live in memory
  (`game/MatchStore.java`, `game/InviteService.java`, `game/RematchService.java`).
- Decks are catalog data keyed by faction (`src/main/resources/game/factions.json:61-106`), validated at startup in
  `CardCatalog` (copies 1–2 `CardCatalog.java:32,34,378-381`; total 30 `:391-392`, `MatchRules.DECK_SIZE`
  `MatchRules.java:16`; faction or neutral pool, playable faction — same `expandDecks` routine).
- The only deck selector is `factionId`: `MatchService.start(player, factionId)` `:97`,
  `startPvp(host, hostFactionId, guest, guestFactionId)` `:141`, `InviteService.create/join(…, factionId)` `:55,:96`,
  `Invite.hostFactionId` (`game/Invite.java:17`), `RematchService.Offer.faction` `:22` / `View.factionId` `:19`,
  request records `StartMatchRequest` (`api/MatchController.java:137`) and `InviteRequest`
  (`api/InviteController.java:111`).
- One seam builds decks: `MatchFactory.shuffledDeck` copies `catalog.deck(faction.id())` (`MatchFactory.java:74-76`),
  from `create(String)` `:32` and `create(String, String)` `:47`.
- The tutorial stages hard-coded card ids from the starter deck (`TutorialScript.java:484`).
- The SPA gets 3 showcase cards per faction (`api/MatchController.java:51-67`); no card pool endpoint, no deck types.
- Player identity: `PlayerAuthenticationToken.playerKey(auth)` (`config/PlayerAuthenticationToken.java:31-33`);
  `/api/**` authenticated, CSRF via `c.spa()` (`config/SecurityConfig.java:24-35`).

Full findings: `context/changes/deck-builder/research.md`.

## Desired End State

- `./mvnw -B verify` runs every `@SpringBootTest` against a real PostgreSQL 19 started by Testcontainers, with the
  schema from Flyway only.
- `GET/POST /api/decks`, `GET/PUT/DELETE /api/decks/{id}` and `GET /api/decks/pool?factionId=` work for the signed-in
  player only; a foreign or unknown deck id answers 404.
- A player's first deck-list read creates their 2 starter decks (named after the faction in the request language).
- Rules enforced server-side: exactly 30 cards, 1–2 copies per card, cards from the deck's faction plus the neutral
  pool; name trimmed 1–40 chars, unique per player; max 20 decks; the last deck cannot be deleted.
- A deck that no longer satisfies the rules (catalog changed) is listed with `valid: false`, cannot start a match,
  and can be opened and fixed in the editor.
- `/new-match`, `/play-friend`, `/join/:code` and the rematch panel show the player's deck list; picking a deck
  starts the action. PvP invites and rematch offers keep a snapshot of the picked deck.
- Lobby has a "Moje talie / My decks" entry leading to the list and a two-column editor (pool | deck).
- `context/foundation/test-plan.md` has risk #7 covered by backend tests and one Playwright user flow.
- Production runs a `postgres:19` service next to the app, with data surviving app deploys and rollbacks.

### Key Discoveries:

- `MatchFactory.shuffledDeck` is the single place a deck enters a match (`MatchFactory.java:74-76`); instance-id
  numbering assumes 30-card decks, which a validated custom deck satisfies.
- Deck rule checks exist only as startup validation in `CardCatalog`; they must be extracted so the same rules can
  reject user input with a 400 instead of aborting startup.
- `InviteControllerTests.java:110-140` has the 2-player `oauth2Login()` + `withCsrf` helpers to copy for deck tests.
- The computer opponent and tutorial do not need player decks (`ComputerOpponent`/`PositionEvaluator` reference no
  card ids; `TutorialScript` needs the starter deck).

## What We're NOT Doing

- No card collection, unlocks, progression or new cards; the pool is the existing catalog.
- No extra deck rules (cost budget, curve, character/event split). Balance gates (`BalanceSimulationTests`) keep
  covering only the starter decks; custom decks are ungated by design.
- No custom deck for the computer opponent (it plays the other faction's catalog starter deck) and none in the tutorial.
- No players table, match history, PvP results or leaderboard (that is `pvp-stats`, which will build on this
  foundation).
- No persistence of in-progress matches, invites or rematch offers (still in memory).
- No drafts: a deck is saved only when it has exactly 30 legal cards (invalid decks exist only via catalog changes).
- No real-backend e2e; Playwright keeps mocking the API.
- No automated DB backups; a documented manual `pg_dump` only.

## Implementation Approach

Bottom-up, each phase green and deployable: database foundation → deck domain + API → decks inside matches → SPA deck
screens → deck pick on match-start screens plus the risk-driven test layer. Between phases 3 and 5 the API changes
from `factionId` to `deckId`; the SPA ships in the same jar, so phase 3 also makes the minimum SPA change to keep the
existing screens working (see Phase 3).

The match code receives a resolved, immutable snapshot `ChosenDeck(Faction faction, String name, List<Card> cards)`.
Controllers resolve `deckId` → `ChosenDeck` through `DeckService` (ownership + validity), so `game/` match code never
touches the database and PvP invites/offers simply hold the snapshot.

## Critical Implementation Details

- **Per-player serialization:** seeding, the 20-deck limit and "cannot delete the last deck" are check-then-act rules.
  Run each deck write in one transaction that first locks the player's `deck_owners` row (`SELECT … FOR UPDATE`);
  the row is created by seeding, so every write path seeds first. On a first request there is no row to lock yet, so
  seeding is claimed atomically: `INSERT INTO deck_owners … ON CONFLICT (player_key) DO NOTHING` (native query), then
  `SELECT … FOR UPDATE`; only the transaction whose insert affected 1 row creates the starter decks. Two parallel
  first requests therefore seed exactly once (no PK 500, no 4 starter decks). Unique `(player_key, lower(name))` is
  also a DB constraint, mapped to 409.
- **Expand-only migrations:** `deploy.sh` rollback swaps only the app image, so a migration must never drop or rename
  what the previous image reads.
- **PostgreSQL 19 is new (released 2026-11-19).** Phase 1 must prove Flyway migrates and validates against 19 in
  Testcontainers and in CI; if the Flyway version in the Boot BOM rejects 19, pin a newer Flyway or fall back to
  `postgres:18` everywhere (dev, tests, prod) and note it in `tech-stack.md`.

## Phase 1: Postgres foundation

### Overview

Introduce PostgreSQL 19, Spring Data JPA and Flyway with the deck schema, wired for dev, tests, CI and production,
plus the documentation changes that move deck building into scope.

### Changes Required:

#### 1. Dependencies

**File**: `pom.xml`

**Intent**: Add persistence and the test database.

**Contract**: `spring-boot-starter-data-jpa`, `spring-boot-starter-flyway`, `org.flywaydb:flyway-database-postgresql`,
`org.postgresql:postgresql` (runtime), `spring-boot-docker-compose` (optional, excluded from the prod jar),
test: `spring-boot-testcontainers`, `org.testcontainers:testcontainers-postgresql` (per `pvp-stats` research
`:55-58,179-204`).

#### 2. Schema

**File**: `src/main/resources/db/migration/V1__decks.sql`

**Intent**: The deck tables.

**Contract**: `deck_owners(player_key text pk, seeded_at timestamptz not null)`;
`decks(id uuid pk, player_key text not null references deck_owners, name varchar(40) not null, faction_id text not
null, created_at, updated_at)` with unique index on `(player_key, lower(name))`;
`deck_cards(deck_id uuid references decks on delete cascade, card_id text, copies smallint check (copies between 1
and 2), primary key (deck_id, card_id))`. Card and faction ids are not foreign keys (catalog lives in JSON).

#### 3. Configuration

**Files**: `src/main/resources/application.properties`, `compose.yaml` (root, new),
`src/test/resources/config/application.properties`

**Intent**: Dev starts Postgres via Boot docker-compose support; every test context gets a Testcontainers Postgres.

**Contract**: main: `spring.jpa.hibernate.ddl-auto=validate`, `spring.jpa.open-in-view=false`,
`spring.datasource.hikari.maximum-pool-size=5` (here, not only in prod: the ~11 cached test contexts share one
Testcontainers Postgres with `max_connections=100`, and the default pool of 10 each would exceed it); root `compose.yaml` with
a `postgres:19` service; test: `spring.datasource.url=jdbc:tc:postgresql:19:///itcardbrawl` (one container per JVM).

#### 4. Production

**Files**: `deploy/compose.yaml`, `deploy/deploy.sh`, `deploy/README.md`, `deploy/db.env.example` (new)

**Intent**: Run Postgres next to the app with persistent data.

**Contract**: service `postgres` (`postgres:19`, named volume `pgdata`, `pg_isready` healthcheck,
`restart: unless-stopped`, no published ports, default Postgres settings,
`env_file: db.env`); `app` gets `depends_on: postgres: condition: service_healthy` and
`SPRING_DATASOURCE_*` in `app.env`; `preflight()` checks `db.env` exists; README: first-time setup, never
`down -v`, manual `pg_dump` backup/restore commands, expand-only migration rule. The app's Hikari pool is capped at 5
by the main `application.properties` (§3).
Before merging Phase 1 to `main` (every push deploys), create `db.env` and add `SPRING_DATASOURCE_*` to `app.env` on
the server; otherwise `preflight()` fails the deploy.

#### 5. Documents

**Files**: `context/foundation/prd.md`, `context/foundation/roadmap.md`, `context/foundation/tech-stack.md`,
`AGENTS.md`, `frontend/README.md`

**Intent**: Record the decision and the new local requirement.

**Contract**: PRD: remove deck building from Non-Goals (`:138`), amend `:130`/`:137` (decks persist; matches still
do not), add an FR for own decks (CRUD, rules, seeding, use in all match starts). Roadmap: unpark deck building and
"persistent player data" (decks only), add a slice with Change ID `deck-builder`. Tech stack: PostgreSQL 19, JPA,
Flyway, Testcontainers. AGENTS.md/README: Docker must run for `./mvnw spring-boot:run` and `./mvnw -B verify`.

### Success Criteria:

#### Automated Verification:

- `./mvnw -B verify` passes with all existing tests running against Testcontainers PostgreSQL 19
- Flyway applies `V1__decks.sql` and Hibernate `validate` passes (app context starts in tests)
- CI `test` job passes on the PR (Docker available on `ubuntu-latest`)

#### Manual Verification:

- `./mvnw spring-boot:run` starts Postgres from the root `compose.yaml` and the app connects
- After deploy, `docker compose ps` on the server shows `postgres` healthy, `/api/ping` is OK and free memory is acceptable
- A second app deploy (and one rollback) leaves the `pgdata` volume and its tables intact

**Implementation Note**: After automated verification passes, pause for the human to confirm the manual checks before Phase 2.

---

## Phase 2: Deck rules and CRUD API

### Overview

Deck domain in `game/`, persistence behind it, and the `/api/decks` endpoints with ownership, limits, seeding and
validity.

### Changes Required:

#### 1. Deck rules

**Files**: `game/DeckRules.java` (new), `game/CardCatalog.java`

**Intent**: One rule set for catalog decks (startup) and player decks (requests).

**Contract**: `DeckRules.check(CardCatalog, String factionId, List<DeckEntry>) → List<DeckProblem>`; `DeckProblem` is
an enum-coded record (`UNKNOWN_FACTION`, `UNKNOWN_CARD`, `FOREIGN_CARD`, `COPIES_OUT_OF_RANGE`, `WRONG_SIZE`) with the
card id where relevant. `CardCatalog.expandDecks` uses it and still fails startup on any problem (existing
`CardCatalogTests` keep passing). Add `CardCatalog.pool(factionId)` = faction cards + neutral cards (ordered as today).

#### 2. Persistence

**Files**: `game/deck/` package (entities `DeckEntity`, `DeckCardEntity`, `DeckOwnerEntity`, repositories)

**Intent**: JPA mapping of the V1 schema; nothing outside the deck service uses it.

**Contract**: entities match V1 exactly (`ddl-auto=validate`); `deck_cards.copies` (`smallint`) maps to a `short`
field (an `int`/`Integer` fails validation with "found [int2], but expecting [integer]").

#### 3. Deck service

**File**: `game/DeckService.java` (new)

**Intent**: All deck use cases, transactional, scoped by player key.

**Contract**:
- `list(playerKey, Language)` → seeds on first call (2 starter decks named with the faction's localized name), returns
  summaries `(id, name, factionId, cardCount, valid)` ordered by `updated_at` desc.
- `get(playerKey, id)` → details `(id, name, factionId, cards[(cardId, copies)], valid, problems)` or empty (→ 404).
- `create(playerKey, name, factionId, entries)`, `update(playerKey, id, name, entries)` (faction immutable),
  `delete(playerKey, id)`.
- `choose(playerKey, id)` → `ChosenDeck` or throws not-found / `DeckInvalidException`.
- Errors: invalid content → `DeckRejectedException(List<DeckProblem>)` (400); name blank/too long → 400; duplicate
  name → 409 `DECK_NAME_TAKEN`; 21st deck → 409 `DECK_LIMIT`; deleting the last deck → 409 `LAST_DECK`.
- Limits as constants: `MAX_DECKS = 20`, `MAX_NAME_LENGTH = 40`.

#### 4. API

**Files**: `api/DeckController.java` (new), `api/DeckErrorView.java` (new), `api/DeckExceptionHandler.java` (new)

**Intent**: REST endpoints under `/api/decks`.

**Contract**: `GET /api/decks`, `POST /api/decks {name, factionId, cards:[{cardId, copies}]}` → 201 + details,
`GET /api/decks/{id}`, `PUT /api/decks/{id} {name, cards}`, `DELETE /api/decks/{id}` → 204,
`GET /api/decks/pool?factionId=` → `{factionId, maxCopies, deckSize, cards: CardFaceView[]}` (localized like
`/api/factions`). Errors carry a stable `code` (and `problems` for 400) that the SPA maps to i18n; `message` stays
Polish runtime text. Foreign/unknown id → 404. Errors use one `record DeckErrorView(String code, String message,
List<DeckProblem> problems)`, produced by one `@RestControllerAdvice` (`DeckExceptionHandler`) for the deck
exceptions, so `DeckController` and the Match/Invite/Rematch controllers (Phase 3) map `DECK_NOT_FOUND`/
`DECK_INVALID` identically without their own handlers.

#### 5. Tests

**Files**: `src/test/java/.../game/DeckRulesTests.java`, `.../api/DeckControllerTests.java` (new)

**Intent**: Prove the rules and the ownership boundary on real Postgres.

**Contract**: rules: each `DeckProblem` + a legal deck + both starter decks legal. API (2 players A/B): seeding on
first list (2 decks, once — not again after deleting one); create/read/update/delete happy path; B gets 404 for A's
deck on GET/PUT/DELETE and B's list never contains A's decks; 400 for 29/31 cards, 3 copies, foreign-faction card,
unknown card, blank/41-char name; 409 duplicate name (case-insensitive), 21st deck, last deck; a deck whose card was
removed from the catalog (row inserted directly) lists as `valid: false` with the problem; CSRF required for writes.
Service: two threads calling `DeckService.list` for a fresh player at once end with exactly 2 starter decks and no
error.

### Success Criteria:

#### Automated Verification:

- `./mvnw -B test -Dtest=DeckRulesTests,DeckControllerTests` passes
- `./mvnw -B verify` passes (including `CardCatalogTests` and `BackendRoutesTests`)

#### Manual Verification:

- With the app running, `GET /api/decks` in the browser (signed in) returns the 2 seeded decks

**Implementation Note**: Pause for manual confirmation before Phase 3.

---

## Phase 3: Decks in matches

### Overview

Replace `factionId` with `deckId` on every match-start path; matches use the snapshot of the chosen deck.

### Changes Required:

#### 1. Chosen deck and factory

**Files**: `game/ChosenDeck.java` (new), `game/MatchFactory.java`

**Intent**: Build a side from a resolved deck instead of the catalog list.

**Contract**: `record ChosenDeck(Faction faction, String name, List<Card> cards)` (immutable copy, 30 cards).
`MatchFactory.create(ChosenDeck player)` (computer: other playable faction's catalog deck) and
`create(ChosenDeck a, ChosenDeck b)`; `shuffledDeck` takes the card list. `ChosenDeck.starter(catalog, factionId)`
gives the catalog deck for the computer, tutorial and tests.

#### 2. Services

**Files**: `game/MatchService.java`, `game/Invite.java`, `game/InviteService.java`, `game/RematchService.java`

**Intent**: Carry the snapshot instead of a faction id.

**Contract**: `MatchService.start(player, ChosenDeck)`, `startPvp(host, ChosenDeck, guest, ChosenDeck)`;
`Invite.hostDeck: ChosenDeck` (replaces `hostFactionId`); `InviteService.create(host, ChosenDeck)`,
`join(code, guest, ChosenDeck)`; `RematchService.offer(id, caller, ChosenDeck, accept)`, `Offer.deck`,
`View(state, byMe, factionId, deckName, reason)`. Faction-playable checks move to deck resolution.

#### 3. Controllers

**Files**: `api/MatchController.java`, `api/InviteController.java`, `api/RematchController.java`

**Intent**: Accept `deckId`, resolve it through `DeckService.choose`.

**Contract**: `StartMatchRequest(UUID deckId)`, `InviteRequest(UUID deckId)`; rematch reuses `StartMatchRequest`.
Unknown/foreign deck → 404 `DECK_NOT_FOUND`; invalid deck → 409 `DECK_INVALID`. `InviteView`/`InviteDetails` add
`deckName` next to the faction id. `/api/matches/tutorial` unchanged.

#### 4. Minimal SPA bridge

**Files**: `frontend/src/app/game/game.service.ts`, `game/invite.service.ts`, `new-match/`, `play-friend/`,
`join-match/`, `match-table/rematch/`

**Intent**: Keep the current screens working until Phase 5: when the player clicks a faction, the SPA fetches
`GET /api/decks` and sends the id of the player's first valid deck of that faction (error notice if none).

**Contract**: request bodies `{ deckId }`; specs updated to the new bodies. Replaced in Phase 5.

#### 5. Tests

**Files**: `MatchControllerTests`, `InviteControllerTests`, `RematchControllerTests`/service tests, `MatchFactoryTests`,
`MatchServiceTests` and other callers of the changed signatures

**Intent**: Prove the chosen deck is what the player draws from, on every path.

**Contract**: a player starts vs computer with an edited deck (e.g. one starter card swapped for
`neu-daily-standup`) and the match's hand + deck multiset equals that deck; same for both sides of an invite and a
rematch; editing/deleting the deck after creating an invite does not change the host's match deck (snapshot);
foreign deck → 404, invalid deck → 409 on all four endpoints; the tutorial still starts. Existing tests switch from
`factionId` to a starter `ChosenDeck` / seeded deck id.

### Success Criteria:

#### Automated Verification:

- `./mvnw -B verify` passes (includes the new chosen-deck tests and the unchanged balance, catalog and tutorial tests)
- `cd frontend && npx ng test --watch=false` passes
- `cd frontend && npm run build` passes

#### Manual Verification:

- Locally: start a match vs computer and a PvP invite/join between two browsers; both use the player's own decks

**Implementation Note**: Pause for manual confirmation before Phase 4.

---

## Phase 4: SPA deck screens

### Overview

"My decks" list and the two-column editor.

### Changes Required:

#### 1. Types and service

**Files**: `frontend/src/app/game/deck.ts`, `game/deck.service.ts` (new)

**Intent**: Mirror the deck API.

**Contract**: `DeckSummary`, `DeckDetails`, `DeckCardEntry`, `DeckPool`, `DeckError` (`code`, `problems`) types;
`DeckService` (`providedIn: 'root'`, typed observables, no error handling) following `invite.service.ts`.

#### 2. Screens and routes

**Files**: `frontend/src/app/decks/` (list), `frontend/src/app/deck-editor/` (editor), `app.routes.ts`, `lobby/lobby.html`

**Intent**: List, create, edit, delete.

**Contract**: routes `decks`, `decks/new?faction=`, `decks/:id` (all `authGuard`). List: deck rows (name, faction
accent via `data-faction`, `N/30`, invalid warning via `ui/notice`), "New deck" (faction choice with
`ui/faction-picker`), Edit, Delete with confirm (`btn-danger`); 409 `LAST_DECK` shown as a notice. Editor: name
input, left column = pool (`ui/card` compact + count/max badge), right column = deck list grouped by card with
copies; click a pool card adds a copy (disabled at max or at 30), click a deck entry removes one; live `N/30`;
Save enabled only at 30 with a name; server errors mapped from `code`/`problems` to i18n; unknown cards of an invalid
deck are shown as removable entries. Lobby gets a `btn btn-secondary btn-md` link "My decks". Lobby/faction copy that
says "ready-made 30-card deck" is reworded.

#### 3. i18n, tokens, specs

**Files**: `i18n/messages.ts`, `pl.ts`, `en.ts`, `src/styles.css` (new role tokens if needed), `*.spec.ts`

**Intent**: Every string in both languages; component specs for logic.

**Contract**: `decks` and `deckEditor` message groups. Specs: list states (loading, list, error, invalid deck, delete
confirm, last-deck error); editor add/remove limits, counter, save enablement, error mapping, edit of an invalid deck;
`httpTesting.verify()` in `afterEach`.

### Success Criteria:

#### Automated Verification:

- `cd frontend && npx ng test --watch=false` passes
- `cd frontend && npm run build` passes

#### Manual Verification:

- In PL and EN: create a deck, rename it, swap cards, delete it; limits and errors read correctly
- Editor layout works at 1280×720 and 1440×900

**Implementation Note**: Pause for manual confirmation before Phase 5.

---

## Phase 5: Deck pick at match start and verification

### Overview

The deck list becomes the entry to every match start, and the risk-driven test layer is added.

### Changes Required:

#### 1. Shared deck list component

**Files**: `frontend/src/app/ui/deck-list/` (new), `new-match/`, `play-friend/`, `join-match/`, `match-table/rematch/`

**Intent**: One component lists the player's decks as pickable items; picking starts the screen's action (start,
create invite, join, offer/accept rematch). Removes the Phase 3 bridge.

**Contract**: input decks + busy deck id, output `picked(deckId)`; invalid decks disabled with a hint; a
"Manage decks" link to `/decks`. Faction tiles leave these screens (`ui/faction-tile` stays only if still used;
otherwise delete it with its spec). Rematch panel replaces `ui/faction-picker` radios with the list.

#### 2. Test plan

**File**: `context/foundation/test-plan.md`

**Intent**: Register the risk this change introduces and how it is covered.

**Contract**: Risk #7 "A player sees, edits or plays someone else's deck, or starts a match with a deck that breaks
the rules" (Impact High, Likelihood Medium, source: this change) with its Risk Response row, and a cookbook entry for
Testcontainers-backed MockMvc tests.

#### 3. E2E

**Files**: `frontend/e2e/fixtures/screens.ts`, `e2e/screens.spec.ts`, `e2e/decks.spec.ts` (new), `e2e/pvp.spec.ts`,
baselines under `e2e/__screenshots__/`

**Intent**: One user flow plus screenshots of the new and changed screens.

**Contract**: `decks.spec.ts` (mocked API with a stateful in-test deck store): open My decks → create a deck →
edit (swap a card) → start a match from the new-match list with it (assert the POST body's `deckId`) → back, delete
it. Screenshot cells: decks list (default, empty-invalid warning, error), editor (default, full 30, error), new-match
deck list (default, busy, invalid deck). `pvp.spec.ts` adapted to the deck list. Baselines regenerated with
`npm run e2e:linux -- --update-snapshots`.

### Success Criteria:

#### Automated Verification:

- `cd frontend && npx ng test --watch=false` passes
- `cd frontend && npm run build` passes
- `npm run e2e:linux` passes (new `decks.spec.ts`, updated `screens.spec.ts` and `pvp.spec.ts`)
- `./mvnw -B verify` passes

#### Manual Verification:

- Full flow on production after deploy: sign in → seeded decks → create/edit → play vs computer → PvP invite/join with own decks → rematch with a different deck → delete
- New and changed screenshots reviewed by eye

**Implementation Note**: After this phase the change is ready for `/10x-impl-review`.

---

## Testing Strategy

### Unit Tests:

- `DeckRulesTests`: every problem code, legal deck, starter decks legal.
- `MatchFactoryTests`: building sides from `ChosenDeck`.
- SPA component specs for the list, editor and deck-list component.

### Integration Tests:

- `DeckControllerTests` on Testcontainers Postgres with two players (ownership, validation, limits, seeding, stale).
- Match/invite/rematch controller tests: the chosen deck is the deck drawn from; snapshot semantics; 404/409.

### Manual Testing Steps:

1. Fresh account: open My decks → 2 starter decks exist.
2. Create a deck with 29 cards → Save disabled; at 30 → saved; duplicate name → error.
3. Delete decks down to one → last delete refused.
4. Start vs computer with the custom deck; PvP host + guest with custom decks; rematch with another deck.
5. Deploy twice and roll back once → decks still there.

## Performance Considerations

- Data is tiny (≤ 20 decks × ≤ 30 rows per player). Deck reads per match start are single-player, indexed by
  `player_key`. Postgres runs with default settings; the server has ample memory (32 GB).

## Migration Notes

- First migration; no existing data. Future migrations expand-only (rollback swaps only the app image).
- Existing players get their starter decks lazily on their first deck-list read.

## References

- Research: `context/changes/deck-builder/research.md`
- Postgres foundation research: `context/changes/pvp-stats/research.md`
- Card pricing / balance: `context/foundation/card-pricing.md`, `context/archive/2026-11-21-full-faction-decks-balance/`
- Two-player test helpers: `src/test/java/com/example/itcardbrawl/api/InviteControllerTests.java:110-140`
- Lessons: `context/foundation/lessons.md` (all endpoints under `/api/**`)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Postgres foundation

#### Automated

- [x] 1.1 `./mvnw -B verify` passes with all existing tests running against Testcontainers PostgreSQL 19 — 89e105b
- [x] 1.2 Flyway applies `V1__decks.sql` and Hibernate `validate` passes (app context starts in tests) — 89e105b
- [x] 1.3 CI `test` job passes on the PR (Docker available on `ubuntu-latest`)

#### Manual

- [x] 1.4 `./mvnw spring-boot:run` starts Postgres from the root `compose.yaml` and the app connects
- [x] 1.5 After deploy, `docker compose ps` on the server shows `postgres` healthy, `/api/ping` is OK and free memory is acceptable
- [x] 1.6 A second app deploy (and one rollback) leaves the `pgdata` volume and its tables intact

### Phase 2: Deck rules and CRUD API

#### Automated

- [x] 2.1 `./mvnw -B test -Dtest=DeckRulesTests,DeckControllerTests` passes — 6a7a3c1
- [x] 2.2 `./mvnw -B verify` passes (including `CardCatalogTests` and `BackendRoutesTests`) — 6a7a3c1

#### Manual

- [x] 2.3 With the app running, `GET /api/decks` in the browser (signed in) returns the 2 seeded decks

### Phase 3: Decks in matches

#### Automated

- [x] 3.1 `./mvnw -B verify` passes (includes the new chosen-deck tests and the unchanged balance, catalog and tutorial tests) — 65e7e47
- [x] 3.2 `cd frontend && npx ng test --watch=false` passes — 65e7e47
- [x] 3.3 `cd frontend && npm run build` passes — 65e7e47

#### Manual

- [x] 3.4 Locally: start a match vs computer and a PvP invite/join between two browsers; both use the player's own decks — 775940d

### Phase 4: SPA deck screens

#### Automated

- [x] 4.1 `cd frontend && npx ng test --watch=false` passes — 6986a5e
- [x] 4.2 `cd frontend && npm run build` passes — 6986a5e

#### Manual

- [x] 4.3 In PL and EN: create a deck, rename it, swap cards, delete it; limits and errors read correctly
- [x] 4.4 Editor layout works at 1280×720 and 1440×900

### Phase 5: Deck pick at match start and verification

#### Automated

- [x] 5.1 `cd frontend && npx ng test --watch=false` passes — 775940d
- [x] 5.2 `cd frontend && npm run build` passes — 775940d
- [x] 5.3 `npm run e2e:linux` passes (new `decks.spec.ts`, updated `screens.spec.ts` and `pvp.spec.ts`) — 775940d
- [x] 5.4 `./mvnw -B verify` passes — 775940d

#### Manual

- [x] 5.5 Full flow on production after deploy: sign in → seeded decks → create/edit → play vs computer → PvP invite/join with own decks → rematch with a different deck → delete
- [x] 5.6 New and changed screenshots reviewed by eye
