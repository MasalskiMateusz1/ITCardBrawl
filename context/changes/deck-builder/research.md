---
date: 2026-12-06T16:10:28+01:00
researcher: Claude (Opus 5.5)
git_commit: e3ca45e
branch: tutorial-mode
repository: a-cards (ItCardBrawl)
topic: "Deck builder: a signed-in player creates and edits their own decks (today: two fixed starter decks)"
tags: [research, deck-builder, catalog, match-factory, persistence, postgres, crud, new-match, e2e]
status: complete
last_updated: 2026-12-06
last_updated_by: Claude (Opus 5.5)
last_updated_note: "User decisions on open questions 1-5 recorded (Decisions section)"
---

# Research: Deck builder — player-owned decks

**Date**: 2026-12-06T16:10:28+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: e3ca45e
**Branch**: tutorial-mode
**Repository**: a-cards (ItCardBrawl)

## Research Question

From `change.md` Notes: "user creates and edits its own decks. Today's decks are two starting decks."

What has to change, and where, so that a signed-in player can create, list, edit and delete their own decks (CRUD on a
user-owned resource) and play with one, given that today each of the 2 playable factions has one fixed 30-card deck?
Motivation (conversation, 2026-12-06): give the 10xBuilder certification a clearly persistent, user-owned CRUD resource.

## Summary

- **Product conflict first.** Deck building is an explicit v1 Non-Goal (`context/foundation/prd.md:138`) and parked on
  the roadmap (`context/foundation/roadmap.md:227`); `prd.md:130` says the player plays ready-made faction decks. The
  PRD/roadmap must be amended in this change. The card-balance work was, however, done per card *in anticipation of*
  a deck builder (`context/archive/2026-11-21-full-faction-decks-balance/research.md:194-200`, `card-pricing.md:176`).
- **Decks today** are a catalog list keyed by faction id: `decks{ factionId: [DeckEntry(card, copies)] }` in
  `src/main/resources/game/factions.json:61-106`, `DeckEntry` at `game/DeckEntry.java:6`. Validated at startup in
  `CardCatalog`: copies 1–2 (`CardCatalog.java:32,34,378`), total = `MatchRules.DECK_SIZE` = 30
  (`MatchRules.java:16`, `CardCatalog.java:391-392`), card from the faction or the neutral pool. No budget/curve rule.
- **Composition (from `factions.json:61-106`):** each of the 2 decks = its 10 faction cards × 2 + 10 neutral cards × 1
  = 30 (20 entries with `copies: 2`, 20 with `copies: 1` across both decks). 11 neutral cards exist; `neu-daily-standup`
  (`factions.json:50`) is in neither deck. With the 2-copy cap, a faction's legal pool is 20 + 22 = 42 copies, so a
  30-card custom deck can differ from the starter by at most 12 copies' worth of choices.
- **One entry point for decks into a match:** `MatchFactory.shuffledDeck` copies `catalog.deck(faction.id())`
  (`MatchFactory.java:74-76`), called for both sides from `create(String, String)` (`MatchFactory.java:47,59-60`).
  The only deck selector anywhere is the `factionId` string: `StartMatchRequest` (`MatchController.java:137`),
  `InviteRequest` (`InviteController.java:111`), rematch reuses `StartMatchRequest`. The tutorial builds its own deck
  from `catalog.deck(...)` with hard-coded card ids (`TutorialScript.java:484`) and must stay on starter decks.
- **No persistence exists.** No JPA/JDBC/Flyway in `pom.xml`; matches live in memory (`MatchStore.java`, class javadoc).
  The `pvp-stats` change has a complete research (`context/changes/pvp-stats/research.md`) with Postgres 17 + JPA +
  Flyway + Testcontainers decisions but no plan and no code; its "Postgres foundation" part is reusable here.
- **Ownership scoping is ready:** `PlayerAuthenticationToken.playerKey(auth)` = `registrationId:name`
  (`config/PlayerAuthenticationToken.java:31-33`), used by existing controllers; `/api/**` is authenticated
  (`SecurityConfig.java:24-29`), CSRF via `c.spa()` (`:35`). `BackendRoutesTests` accepts `/api/decks` as is.
- **SPA has no card-pool data.** `GET /api/factions` sends only 3 showcase cards per faction
  (`api/MatchController.java:51-67`); there is no catalog/pool endpoint and no TS type for deck contents. A card pool
  endpoint is required for the editor.

## Detailed Findings

### Catalog and deck validation (backend)

- `factions.json` top level: `secondPlayerBonus` (:2), `rulesExample` (:3), `factions[]` (:4-24), `cards[]` (:26-60),
  `decks` (:61-106). Loaded once by `GameConfig.cardCatalog` → `CardCatalogLoader.load` → `new CardCatalog(...)`;
  validation errors abort startup (worker report; `GameConfig.java:17-20`).
- Deck rules enforced in `CardCatalog` (verified lines): copies in `[MIN_COPIES=1, MAX_COPIES=2]`
  (`CardCatalog.java:32,34,378-381`), deck total `== DECK_SIZE` (`:391-392`). Faction/neutral membership and
  "faction must be playable" checks are in the same `expandDecks` routine (worker report, same file).
- `CardCatalog.deck(factionId)` (`:145`) returns the expanded list in file order; `cardsOf(factionId)` (`:136`) returns
  faction cards without neutrals; `isNeutral(card)` (`:111`). There is no "legal pool for faction" method.
- Character/event split: each starter deck has 15 characters and 15 events (worker arithmetic from the JSON; asserted by
  `CardCatalogTests.realCatalogLoads`, worker report :100-101). This 15/15 split is a test assertion and a pricing-doc
  convention (`card-pricing.md:232`), not a `CardCatalog` validation rule.
- Reusable validation: the per-entry and total checks today run only against catalog data at startup. A custom-deck
  validator would apply the same rules (size 30, copies 1–2, faction + neutral pool, playable faction) to user input
  and return 400 instead of failing startup — a candidate for extraction into a shared `game/` rule.

### Where a deck enters a match

- Vs computer: `POST /api/matches` `{factionId}` → `MatchService.start` → `MatchFactory.create(String)`
  (`MatchFactory.java:32`); the computer takes the other playable faction's starter deck.
- PvP: `POST /api/invites {factionId}` stores `Invite.hostFactionId`; join `POST /api/invites/{code}/join {factionId}`
  → `MatchService.startPvp(host, hostFactionId, guest, guestFactionId)` → `MatchFactory.create(String, String)`
  (worker report, `InviteService`, `MatchService.java:141-155`).
- Rematch: `POST /api/matches/{id}/rematch[/accept]` reuses `StartMatchRequest.factionId`; `RematchService.Offer`
  keeps the faction (worker report, approximate lines).
- Shared step: `shuffledDeck` (`MatchFactory.java:74-76`) copies the catalog deck, shuffles it with the injected
  `RandomGenerator`, numbers instances. Instance-id numbering and `MatchFactoryTests` assume each deck has
  `DECK_SIZE` cards (bonus card id `2*DECK_SIZE+1`, worker report). `MatchSide` stores `Faction` + `List<CardInstance>`,
  no deck id.
- Engine/AI: `MatchEngine` draw has no deck-specific logic; `ComputerOpponent`/`PositionEvaluator` reference no card
  ids (worker grep; not read in full).
- Tutorial: `TutorialScript` stages specific card ids and takes them out of `catalog.deck(faction.id())`
  (`TutorialScript.java:484`); it must keep the starter decks.
- Natural seam: resolve a deck id to `List<Card>` in the service layer and add a `MatchFactory` overload taking
  resolved card lists, keeping `create(String...)` for computer/tutorial/default.

### Persistence and identity

- No DB: `pom.xml` dependencies are security, oauth2-client, webmvc, websocket, security-messaging, devtools and test
  starters (worker report, `pom.xml:33-74`); no `db/migration`, no root `compose.yaml`.
- `pvp-stats` research decisions reusable as a foundation (`context/changes/pvp-stats/change.md:12`,
  `research.md:55-58,151-247`): Postgres 17, Spring Data JPA, Flyway (`ddl-auto=validate`, `open-in-view=false`),
  root `compose.yaml` via Boot docker-compose support, Testcontainers (all 12 `@SpringBootTest` classes need a
  datasource — open wiring choice: `jdbc:tc:` URL vs `@ServiceConnection`), prod `postgres:17` service in
  `deploy/compose.yaml` with named volume and healthcheck, expand-only migrations because rollback swaps only the app
  image (`deploy.sh` rollback), 1 GB RAM server risk (`deploy/README.md:16`).
- Ownership: `PlayerAuthenticationToken.playerKey(OAuth2AuthenticationToken)` (`:31-33`); controllers take
  `OAuth2AuthenticationToken` and call it (`InviteController`, `MatchController`, `RematchController`). Cancel of
  another player's invite returns 404 — the pattern for foreign decks.
- Test helpers: `InviteControllerTests.java:110-140` — `Player` record, `login(player)` via `oauth2Login()`,
  `withCsrf`; copied per class, no shared helper.
- CI `test` job runs `./mvnw -B verify` on `ubuntu-latest` without a container, so Docker for Testcontainers should be
  available (inferred, never run).

### Frontend

- Routes are eager, guarded by `authGuard` (`frontend/src/app/app.routes.ts:3-20`); a `decks` route fits the pattern.
- Lobby menu is a `<nav>` of `btn btn-secondary btn-md` router links (`lobby/lobby.html:56-90`); copy "ready-made
  30-card deck" in `pl.ts:47-48`, `en.ts:34-35` and the faction tile deck line (`ui/faction-tile/faction-tile.html:29`)
  will need rewording.
- Match start: tile click immediately calls `GameService.startMatch(factionId)` → `POST /api/matches {factionId}`
  (`new-match/new-match.ts:89-111`, `game/game.service.ts:33-35`). Invite/join/rematch bodies also carry only
  `factionId` (`game/invite.service.ts:35-57`, `game.service.ts:42-46`); rematch uses `ui/faction-picker`.
- Services: `providedIn: 'root'`, typed observables, no error handling (401 via `authInterceptor`); `InviteService` has
  the create/get/delete shape to copy. Types are hand-written mirrors in `game/match.ts` (`CardFaceView` :22-34).
  `RULES.deckSize` mirrors `MatchRules` (`game/rules.ts:6-11`).
- Editor building blocks: `ui/card` (`full`/`compact`, `selected`, `playable`), no count badge; `ui/notice` for errors;
  `ui/faction-picker` for "choose faction"; graveyard list (`match-table/graveyard-list`) as a list + detail pattern.
  The `CardFaceView` → card-props mapping is duplicated in 3 places (`faction-tile.ts:69-84`, `rules.ts:97-105`,
  graveyard list).
- e2e: API fully mocked (`e2e/mock-api.ts:15-61`), per-state screenshot tests in `e2e/screens.spec.ts`, Linux-only
  baselines; lobby and new-match baselines will change.

### Balance

- `BalanceSimulationTests` gates 40–60% win rate per faction × start cell only on the two starter decks
  (`card-pricing.md:318-323`, worker report `BalanceSimulationTests.java:79-87`). Custom decks are ungated.
- Known risk: a deck of only cheap cards amplifies the first-player tempo edge
  (`archive/2026-11-21-full-faction-decks-balance/research.md:326-332`); an aggro deck exists only as a report-only test.
- `CardPricing.value(card)` gives each card's worth in cost points (`game/CardPricing.java`, not wired into catalog
  validation) — usable for a deck-level rule, but no such rule is defined anywhere.

## Code References

- `src/main/resources/game/factions.json:61-106` — starter decks per faction
- `src/main/java/com/example/itcardbrawl/game/DeckEntry.java:6` — `DeckEntry(String card, int copies)`
- `src/main/java/com/example/itcardbrawl/game/CardCatalog.java:32,34,111,136,145,378-392` — copy limits, pool helpers, deck size check
- `src/main/java/com/example/itcardbrawl/game/MatchRules.java:16` — `DECK_SIZE = 30`
- `src/main/java/com/example/itcardbrawl/game/MatchFactory.java:32,47,59-60,74-76` — match creation and the deck seam
- `src/main/java/com/example/itcardbrawl/game/TutorialScript.java:484` — tutorial takes cards from the starter deck
- `src/main/java/com/example/itcardbrawl/api/MatchController.java:51-67,137` — `/api/factions`, `StartMatchRequest`
- `src/main/java/com/example/itcardbrawl/api/InviteController.java:111` — `InviteRequest(factionId)`
- `src/main/java/com/example/itcardbrawl/config/PlayerAuthenticationToken.java:31-33` — player key
- `frontend/src/app/new-match/new-match.ts:89-111` — one-click start by faction
- `frontend/src/app/game/game.service.ts:25-46`, `game/invite.service.ts:35-57` — match/invite/rematch request bodies

## Architecture Insights

- Deck rules belong in Java (`game/`), per AGENTS.md; the SPA editor only displays the server's validation result.
- A deck is faction-bound (faction cards + neutral pool), so "pick a deck" can replace or follow "pick a faction".
- Keeping `factionId` alone as the default (= starter deck) preserves the computer opponent, tutorial, PvP and
  existing tests; `deckId` can be an optional addition.
- Saved decks reference card ids; a later catalog change (card removed, copy limit changed) can invalidate saved decks,
  so validation must run at match start, not only on save.

## Historical Context (from prior changes)

- `context/foundation/prd.md:124,130,137,138` — 30-card faction decks; ready-made decks only; no persistent saves;
  Non-Goal "Brak budowania talii, kolekcji kart i odblokowań". Supported as current text.
- `context/foundation/roadmap.md:227,232` — deck building and persistent player data parked. Supported.
- `context/archive/2026-11-21-full-faction-decks-balance/research.md:194-200` — user intent to add own-deck building
  later; balance done per card for that reason. `plan.md:39,200` — CardPricing as a shared measure for "the future
  deck builder".
- `context/changes/pvp-stats/research.md` — Postgres foundation research, complete, written on branch `pvp` @50ee38c;
  its `MatchStore`/`MatchService` line anchors may have drifted on `tutorial-mode`.

## Related Research

- `context/changes/pvp-stats/research.md`
- `context/archive/2026-11-21-full-faction-decks-balance/research.md`

## Decisions (user, 2026-12-06)

Answers to open questions 1–5 below; they supersede those questions.

1. **PRD amendment: yes.** Deck building leaves the Non-Goals; PRD (`prd.md:130,137,138`) and roadmap
   (`roadmap.md:227,232`) are updated in this change.
2. **Postgres in this change, running in a container.** The Postgres foundation (JPA, Flyway, Testcontainers, root
   `compose.yaml` for dev, `postgres:17` service in `deploy/compose.yaml` for prod) is built here, following the
   `pvp-stats` research decisions; `pvp-stats` later builds on it.
3. **Deck rules = today's catalog rules only:** exactly 30 cards, 1–2 copies per card, cards from the deck's faction
   plus the neutral pool. No budget/curve/type-split rule.
4. **Custom decks are usable vs computer and in PvP** (invite create, invite join, rematch), not in the tutorial.
5. **Start-match UX: a list of decks directly** (not faction tiles first); the deck implies the faction.

Still open for `/10x-plan`: how starter decks appear in that list (read-only entries / copy as a template), limits
(question 6), stale decks (7), Testcontainers wiring and prod memory (8).

## Open Questions

1. **PRD amendment:** move deck building out of Non-Goals (and persistent player data, at least for decks) — the user's
   call; the plan must include the PRD/roadmap edits.
2. **Sequencing with `pvp-stats`:** build the Postgres foundation inside this change, or plan a foundation-only slice of
   `pvp-stats` first?
3. **Deck rules:** keep only the catalog rules (30 cards, 1–2 copies, faction + neutral) or add a deck rule (e.g. a
   minimum number of characters, or a cost/`CardPricing` budget) to curb aggro decks and give the "business logic"
   more weight?
4. **Where custom decks are usable:** vs computer only (smallest), or also PvP invites/rematch (more request bodies,
   invite views, `pvp.spec.ts`)?
5. **Start-match UX:** faction tile then deck choice, or a deck list instead of faction tiles; where starter decks
   appear (as read-only templates to copy?).
6. **Limits:** max decks per player, deck name length/uniqueness.
7. **Stale decks:** what the UI shows when a saved deck no longer validates against the catalog.
8. **Testcontainers wiring** choice and **prod memory** for Postgres (inherited open questions from `pvp-stats`).
