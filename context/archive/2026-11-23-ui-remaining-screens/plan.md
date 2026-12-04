# Remaining screens on the prod-ui design system Implementation Plan

## Overview

Rebuild `/sign-in`, `/` (lobby) and `/new-match` from the prod-ui canvas artboards `Login.dc.html`,
`Main.dc.html` and `FactionSelect.dc.html` (https://claude.ai/artifact/UDTNmTGxfcCzaZ4v1yyd5t), and add
the `/rules` screen drawn in `Rules.dc.html`. The screens use the prod-ui token layer
(`frontend/src/styles.css`) and the `ui/card` component, plus new shared pieces: global ground and focus
ring, shared button classes, brand mark, notice and a segmented language switch. Every screen owns its
header (no shell header). The data the designs need comes from the backend: faction keywords and
showcase cards on `GET /api/factions`, and a new `GET /api/rules`. The board's two duplicated button
styles move onto the shared classes. A Playwright state gate covers the four screens. Research charges
1–5 (`research.md` `## Charges`) map onto phases 2–7.

## Current State Analysis

- These five targets read 0 tokens and import 0 `ui/` pieces: `sign-in`, `lobby`, `new-match`,
  `app.css` and `language-switch.css` (research Summary). `styles.css:4-5` keeps `body` unstyled, and
  the focus ring is scoped to `app-match-table` (`styles.css:106-113`) (charge 1).
- `app.html:1-6` renders `<header><h1>ItCardBrawl</h1><app-language-switch/></header>` unless the
  route has `data.fullscreen`, which only `/match` sets (`app.routes.ts:13-17`). This gives `/new-match`
  two `h1`s (charge 2).
- The board's button looks live in component CSS: base `match-table.css:187-198` (repeated at
  `board-overlay.css:69-78`), primary `match-table.css:200-207`, disabled `:209-217`, link-button
  `.exit`/`.play-again` `:272-283`, close hover `board-overlay.css:80-82` (charge 3).
- 8 literal spacing/size values exist across the target CSS (charge 4), and the artboards add values
  with no token (research *Design: the three artboards*).
- On `/new-match`, `factions` starts as `[]` (`new-match.ts:23`), so loading and empty look identical. No
  `.message` on these screens has a `role` (charge 5).
- `FactionSummary` is `{id, name, description}` (`MatchController.java:53-56,134`, `game/match.ts:3-7`).
  There is no rules endpoint and no `/rules` route (`app.routes.ts:8-20`).
- Specs pin DOM order on these screens: lobby's first `button`/`a`, new-match radios and Start, the
  shell `header > h1`, sign-in's exactly-two `<a>` (research *DOM contracts pinned by specs*).

## Desired End State

All five routes share the board's dark ground, fonts and focus ring.

- **`/sign-in`** matches `Login.dc.html`:
  - left half: the faction backgrounds, the divider and the "Developerzy vs Testerzy" pills;
  - right half: the language switch, the brand mark, a headline and a typed notice;
  - a light GitHub button and a secondary Google button.
- **`/`** matches `Main.dc.html`:
  - a header with the brand, language switch, user chip (avatar or initial, name, provider) and sign-out;
  - a centre menu panel with a welcome line, h1, a subtitle built from rule numbers, a primary "Nowa partia" and a secondary "Zasady gry".
- **`/new-match`** matches `FactionSelect.dc.html`:
  - a two-column grid of faction tiles;
  - clicking a tile starts the match;
  - each tile shows keyword chips and 1 full + 2 compact `app-card` showcase cards with real art.
- **`/rules`** matches `Rules.dc.html`, with numbers, the example card and keyword definitions served by `GET /api/rules`.
- **The board** looks as before, apart from the explained button delta, and uses the shared button classes.
- **States:** every screen has token-based loading, empty and announced-error states.

Verify with `./mvnw -B verify`, `cd frontend && npx ng test --watch=false`, `npm run build` (no budget
warning) and `npm run e2e` (board + new `screens.spec.ts` baselines). Also compare by eye against the four
artboards at 1440×900.

### Key Discoveries:

- English copy for every screen is in the EN artboards `LoginEn`, `MainEn`, `FactionSelectEn` and
  `RulesEn` (`.dc.html`, same canvas). Read them with the artifacts `read_file` tool when writing `en.ts`;
  the PL artboards hold the Polish copy.
- `AbilityKeyword.describe(int amount)` (`game/AbilityKeyword.java:44-53`) builds per-card text that needs
  an amount. The Rules screen needs amount-free definitions ("Po zagraniu zadaje przeciwnikowi podane
  obrażenia"), so the keyword enum gains one more localized text per value, keeping one source.
- `GraveyardCardView.of(instance, language)` (`api/MatchView.java:248-254`) already maps a card to
  everything `app-card` renders. A showcase view can follow it without `instanceId`.
- `Player.provider` (`auth.service.ts:7`) gives the user chip its "· GitHub" / "· Google" suffix.
- All rule numbers on the artboards match `MatchRules`: `MAX_HP` 30 `:21`, `DECK_SIZE` 30 `:16`,
  `BUDGET_CAP` 10 `:23`, `HAND_LIMIT` 10 `:28`, `BOARD_LIMIT` 5 `:31`, `TURN_LIMIT` 45 s `:34`.
- Component style budget is 4 kB warn / 8 kB error (`frontend/angular.json`). Shared looks go in
  `styles.css` (as `.sr-only` does) so the screens' own CSS stays small.
- Board baselines (15 states × 2 viewports, `frontend/e2e/__screenshots__/match-board.spec.ts/`) are
  Linux-only and are regenerated with `npm run e2e:linux -- --update-snapshots` (`package.json:11`).
  This needs Docker locally.

## What We're NOT Doing

- Decorative cards on `/sign-in`. Card data is behind authenticated `/api/**` (lessons file), and no
  public endpoint is added. The left half keeps the backgrounds and pills.
- A `Result` screen. Game over stays the board overlay from prod-ui.
- "do 15 minut" in the lobby subtitle. No rule enforces it.
- Mobile layout (`context/foundation/prd.md:135`). The mobile screenshot cell is N/A.
- A public (signed-out) Rules page.
- New npm dependencies, a component library, or a second palette.
- Self-hosted fonts (prod-ui follow-up F5) and the match-table split (F7).
- Restyling board elements other than its buttons.

## Implementation Approach

Data first, then contract, then pixels, then states. This is the same order prod-ui used.

- **Phase 1** gives the frontend every number and card it will render, so no screen invents data.
- **Phase 2** builds the global layer and shared pieces once.
- **Phase 3** moves the board onto them while its baselines still guard it.
- **Phases 4–6** build the screens. Specs are updated deliberately where the markup changes, and every changed `describe`/`it` is listed in the phase commit.
- **Phase 7** adds the loading, empty and error states and pins the visual gate.

Interaction semantics (decided in planning):
- **New match:** each faction tile is a `<button type="button">` named "Zagraj jako {name}" that starts a match immediately. While starting, every tile is disabled, and the clicked tile shows a progress label. A failed start re-enables the tiles and shows an alert. The language-switch refetch with cancellation (`new-match.ts:42-46`) stays.
- **Lobby:** "Wyloguj" stays a `<button>` (it POSTs), styled as the artboard's outlined control. "Nowa partia" and "Zasady gry" are `routerLink` anchors in `<nav aria-label>`.
- **Rules:** `/rules` sits behind `authGuard`. Its "Wróć do menu" link goes to `/`.

## Critical Implementation Details

- **User experience spec.** Sign-in notices use `role="alert"` for `loginFailed` and `serverUnavailable`, and `role="status"` for `loggedOut`. Each kind has its own tint (danger / testers accent / developers accent). Heading order: `/sign-in`, `/` and `/rules` have one `h1` each; Rules panel titles are `h2`. Decorative backgrounds and pills carry `aria-hidden="true"`.
- **Timing & lifecycle.** Making every route fullscreen removes the header flash before `NavigationEnd` (`app.ts:17-23`, `initialValue: false`), because no header exists anymore. The `fullscreen` route flag and `App.fullscreen` can then be deleted, rather than set on every route. `app.spec.ts:52` pins `{fullscreen: true}` on `/match`, so it changes in the same phase.

## Phase 1: Backend data

### Overview

Serve the data the new screens render: faction keywords and showcase cards, and a rules endpoint with
constants, keyword definitions and the example card.

### Changes Required:

#### 1. Faction showcase in the catalog

**File**: `src/main/resources/game/factions.json`, the catalog loader in `src/main/java/com/example/itcardbrawl/game/`

**Intent**: Name each playable faction's three showcase cards in data, the way `secondPlayerBonus` names
a card. The SPA then never picks cards.

**Contract**: Each playable faction gains `"showcase": ["<cardId>", "<cardId>", "<cardId>"]`: the first
is shown full, the next two compact. Developers: `dev-tech-lead`, `dev-junior`, `dev-force-push`.
Testers: `tst-qa-lead`, `tst-intern`, `tst-edge-case`. Loading fails fast on an unknown id or a card of
another faction (neutral allowed), matching the catalog's existing validation style.

#### 2. Factions endpoint

**File**: `src/main/java/com/example/itcardbrawl/api/MatchController.java`

**Intent**: The faction tiles need keyword chips and showcase cards.

**Contract**:
- `FactionSummary(String id, String name, String description, List<String> keywords, List<CardFaceView> showcase)`.
- `keywords` lists the distinct `AbilityKeyword` names of the faction's own cards, in enum order, as localized labels.
- New record `CardFaceView(String cardId, String name, CardType type, int cost, String faction, Integer attack, Integer health, AbilityView ability, Integer duration, List<EffectView> effects, String text)`. It is built from a `Card` like `GraveyardCardView.of` (`MatchView.java:248-254`); place it in `MatchView` next to that record.
- New fields are appended.

#### 3. Rules endpoint

**File**: `src/main/java/com/example/itcardbrawl/api/MatchController.java` (or a new `RulesController` under `/api`), `game/AbilityKeyword.java`

**Intent**: One source for every number and definition the Rules screen and lobby subtitle show.

**Contract**:
- `GET /api/rules` (authenticated like every `/api/**` route, per `lessons.md`) returns `RulesView(int maxHp, int deckSize, int budgetCap, int handLimit, int boardLimit, int startingHand, int turnSeconds, String secondPlayerBonus, List<KeywordRuleView> keywords, CardFaceView exampleCard)`.
  - `secondPlayerBonus` is the localized card name.
  - `exampleCard` is `tst-manual`, named in `factions.json` as `"rulesExample"`.
- `KeywordRuleView(String keyword, String name, String description)`, for every `AbilityKeyword` value in enum order.
- `AbilityKeyword` gains an amount-free localized rule text per value (pl + en). `describe(int)` is unchanged.
- The values come from `MatchRules` constants, not literals.

#### 4. Backend tests

**File**: `src/test/java/com/example/itcardbrawl/api/MatchControllerTests.java`, catalog tests

**Intent**: Pin the new JSON shapes and the catalog validation.

**Contract**:
- `/api/factions` returns `keywords` and three `showcase` cards per faction, in both languages.
- `/api/rules` returns the `MatchRules` values, every keyword and `tst-manual`.
- `/api/rules` returns 401 without a session.
- A catalog with an unknown showcase id fails to load.
- Test descriptions `.as(…)` are in Polish (`AGENTS.md`).

#### 5. Frontend mirror

**File**: `frontend/src/app/game/match.ts`, `game/game.service.ts`, specs that build `FactionSummary`

**Intent**: Types and the service call for the new data.

**Contract**:
- `FactionSummary` gains `keywords: string[]` and `showcase: CardFace[]`.
- New `CardFace` and `RulesView` / `KeywordRule` types.
- `GameService.rules(): Observable<RulesView>` calls `GET /api/rules`.
- Fixtures in `new-match.spec.ts` get default values.

### Success Criteria:

#### Automated Verification:

- Backend tests pass: `./mvnw -B verify`
- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes: `cd frontend && npm run build`

#### Manual Verification:

- In a running app, `GET /api/factions` shows keywords and three showcase cards per faction, and `GET /api/rules` shows the rule numbers, five keywords and `tst-manual`

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Global layer and shared pieces

### Overview

Give every route the dark ground, fonts and focus ring. Add the tokens and shared pieces the screens
need. Drop the shell header. Record the UI rule (charges 1, 2, 3, 4).

### Changes Required:

#### 1. Global ground and focus

**File**: `frontend/src/styles.css`

**Intent**: Screens stop opting out of the design system (charge 1).

**Contract**:
- `body` gets `margin: 0`, background `--color-bg`, color `--color-text`, font `--font-body`.
- Base `a` uses `--color-link` → `--color-link-hover`.
- The focus ring rule (`styles.css:110-113`) drops the `app-match-table` scope and applies to `button`, `a` and `[tabindex]:not([tabindex='-1'])` everywhere.
- Update the header comment at `:4-5` and the ring comment at `:105-109` to say why: every screen is dark now.

#### 2. New tokens

**File**: `frontend/src/styles.css`, `context/changes/ui-remaining-screens/design-reference.md` (new)

**Intent**: Role-named tokens for every artboard value that has none (charge 4), with the raw values
recorded in the change folder like prod-ui did.

**Contract**:
- `design-reference.md` lists each new value with its artboard line.
- Tokens (names may be adjusted, roles must stay):
  - `--color-ground` #12151b (screen ground on Login/Main/FactionSelect/Rules)
  - `--color-scrim` rgba(11,13,17,.45)
  - `--color-panel-glass` rgba(18,22,28,.92)
  - `--color-provider-github` #f0f3f6 / `--color-on-provider-github` #1f2328
  - `--color-notice-danger|warning|info` (accent at .12 alpha) with their line colours from `--color-danger` and the faction accents
  - `--radius-control` 10
  - `--radius-panel` 20
  - `--radius-menu` 24
  - `--shadow-panel` 0 30px 80px rgba(0,0,0,.5)
  - `--shadow-tile` 0 16px 40px rgba(0,0,0,.4)
  - type sizes `--text-xs` 13, `--text-sm` 14, `--text-md` 15/16, `--text-lg` 17/18, `--text-xl` 22/24, `--text-display-sm` 34, `--text-display` 40/44, `--text-display-lg` 48
  - control heights `--control-sm` 44, `--control-md` 56, `--control-lg` 68
  - any spacing step missing from `--space-*` (24/28/32/36/48/56/64)
- The faction accents for the notice lines are read through `[data-faction]` sets or new aliases, never as hex in components.

#### 3. Shared button classes

**File**: `frontend/src/styles.css`

**Intent**: One button system (charge 3). The Board adopts it in Phase 3.

**Contract**:
- Global classes:
  - `.btn` (base: `--control-sm`, `--radius-control`, raised bg, border `--color-border`, 600 weight, `font: inherit`, pointer);
  - `.btn-primary` (accent bg + `--color-on-accent`, display font). The accent comes from `--btn-accent`, defaulting to `--color-text` like End turn, so Main sets the testers orange via `data-faction`;
  - `.btn-secondary` (raised + `--color-border-strong`);
  - `.btn-ghost` (transparent, `--color-text-secondary`);
  - `.btn-link` (the board's `.exit` look);
  - size modifiers `.btn-md` and `.btn-lg`.
- Each class has hover (token change), `:disabled`/`[aria-disabled=true]` (`--color-raised` bg, `--color-text-muted`, `not-allowed`) and the global focus ring.
- They work on both `<a>` and `<button>`.

#### 4. Shared UI pieces

**File**: `frontend/src/app/ui/brand-mark/*`, `ui/notice/*`, `frontend/src/app/i18n/language-switch.*`

**Intent**: The pieces repeated across artboards, built once.

**Contract**:
- `app-brand-mark`: input `size: 'md' | 'lg'` (48/28 on Main, 56/34 on Login). It renders the "</>" tile in the developers accent and the "ITCard" + "Brawl" wordmark in the testers accent. Its text comes from i18n. It is not a heading.
- `app-notice`: inputs `kind: 'danger' | 'warning' | 'info'` and the projected text. It renders an icon plus the text. Its role is `alert` for danger/warning and `status` for info.
- Language switch: becomes the segmented control from the artboards (bordered group, 48×44 buttons; pressed = `--color-border` bg + `--color-text`, the other transparent + muted). It keeps `role=group`, `aria-label`, `lang` and `aria-pressed` (`language-switch.spec.ts:28-39`).
- Inline templates are allowed only for pieces with no logic (`AGENTS.md:33`). `app-notice` and `app-brand-mark` get the full file split and a spec.

#### 5. Shell without header

**File**: `frontend/src/app/app.html`, `app.ts`, `app.css`, `app.routes.ts`, `app.spec.ts`

**Intent**: Screens own their headers (charge 2).

**Contract**:
- `app.html` is just `<router-outlet />`.
- The `fullscreen` signal, router subscription and `/match` route `data` are removed.
- `app.spec.ts` asserts the router outlet and that the shell renders no `header` on `/` or `/match`. The header/h1/language assertions (`:44-48,52,59,64`) are replaced.
- `app.css` is removed if empty.

#### 6. Agent rule

**File**: `AGENTS.md` (`## UI`, outside any CLI-managed block)

**Intent**: Persist the contract for the next agent (10x-ui "Utrwal to").

**Contract**: Add these rules:
- Every screen owns its header and full viewport.
- Use `.btn*` classes from `styles.css` for every button or button-like link, and check `ui/` (`card`, `card-back`, `brand-mark`, `notice`) before creating a component.
- No literal colours, sizes or px values in component CSS: add a token in `styles.css` first.
- The visual gate lives in `frontend/e2e/screens.spec.ts` and `match-board.spec.ts`.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes without a component style budget warning: `cd frontend && npm run build`
- Board screenshot suite still passes (the global layer must not change the board): `cd frontend && npm run e2e`
- No hex literal in the new pieces: `! grep -rnE '#[0-9a-fA-F]{3,8}\b' frontend/src/app/ui/brand-mark frontend/src/app/ui/notice frontend/src/app/i18n/language-switch.css`

#### Manual Verification:

- Sign-in, lobby and new-match render dark with the body font, and Tab shows the token focus ring on every control
- No route shows the old shell header

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Board on the shared buttons

### Overview

Remove the board's duplicated button styles in favour of `.btn*` (charge 3), and re-pin its baselines
with the delta explained.

### Changes Required:

#### 1. Board buttons

**File**: `frontend/src/app/match-table/match-table.html`, `match-table.css`, `board-overlay/board-overlay.{html,css}`, `status-panel/*` if its buttons match a variant

**Intent**: One button definition across the app.

**Contract**:
- Turn-bar buttons, `.exit`, `.play-again` and `.overlay-close` get `.btn` plus a variant: End turn → `.btn-primary .btn-md`-equivalent at 48px; exit/play-again → `.btn-link`; close/log/cancel → `.btn`.
- Their rules at `match-table.css:187-217,272-283` and `board-overlay.css:69-82` are deleted.
- Existing class names stay on the elements, because `match-table.spec.ts` and `match-board.spec.ts` select by them.
- Board-only looks (the graveyard pill, status targets, card actions) stay in their components.
- `match-table.css` must end under the 4 kB component budget (it is 4.03 kB built before this phase). Besides deleting the button rules, merge its duplicated selector blocks (`.aside` ×3, `.card-action` ×2, `.turn-bar` ×2, `.turn-bar button:disabled` ×2). Doing this must not change any pixels: the board baselines guard it.

#### 2. Re-pinned baselines

**File**: `frontend/e2e/__screenshots__/match-board.spec.ts/*`

**Intent**: The new button hover/disabled/focus looks show up in the board screenshots.

**Contract**:
- Regenerate with `npm run e2e:linux -- --update-snapshots` only after reviewing the diff report.
- The phase commit message lists which states changed and why: for example, "End turn gains hover", "exit link radius 12 → 10".
- A delta that isn't a button is a regression to fix, not to re-pin.
- Decided after Phase 2: the re-pin also takes in Phase 2's board deltas. These are the wider segmented language switch in the board's top-right (it moves "Wyjdź do menu"), the sub-pixel text shifts from the global body font, and the game-over player panel now showing the player name. List them in the commit message as well. Any other non-button delta is still a regression.

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes without a component style budget warning: `cd frontend && npm run build`
- No base-button duplicates remain: `! grep -nE '^\.turn-bar button,|^\.overlay-close \{' frontend/src/app/match-table/match-table.css frontend/src/app/match-table/board-overlay/board-overlay.css`
- Board screenshot suite passes against re-pinned baselines: `cd frontend && npm run e2e`

#### Manual Verification:

- The Playwright diff report before re-pinning shows changes only on buttons, and each change is listed in the commit message
- A full match plays as before with mouse and keyboard

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 4: Sign-in and lobby

### Overview

Build `/sign-in` from `Login.dc.html` and `/` from `Main.dc.html` (charges 3, 4).

### Changes Required:

#### 1. Sign-in

**File**: `frontend/src/app/sign-in/sign-in.{html,css,ts,spec.ts}`

**Intent**: The Login artboard minus the decorative cards.

**Contract**:
- `<main>` split layout: an `aria-hidden` left half with `[data-faction=developers]`/`[data-faction=testers]` backgrounds via `--faction-bg`, the divider and the accent pills. The right column holds the language switch top-right, `app-brand-mark size="lg"`, h1, lead text, `app-notice`, the GitHub (`.btn` + provider tokens) and Google (`.btn-secondary`) buttons with their icons, and the footnote.
- The notice maps `loginFailed` → danger, `serverUnavailable` → warning, `loggedOut` → info.
- The page still renders exactly two `<a>` (`sign-in.spec.ts:44-48`). The brand mark is not a link.
- `.message` is replaced by `app-notice`. `sign-in.spec.ts:74` and the message assertions are updated to the notice and its role.
- New i18n keys (pl + en) for the h1, lead, footnote, pill labels and the "vs".

#### 2. Lobby

**File**: `frontend/src/app/lobby/lobby.{html,css,ts,spec.ts}`

**Intent**: The Main artboard, with the Rules link wired in Phase 6.

**Contract**:
- Faction-background halves under `--color-scrim`.
- Header: `app-brand-mark`, language switch, user chip (avatar `img` or an initial when `avatarUrl` is null, `displayName`, provider label), and the logout `<button class="btn btn-ghost">` with `[disabled]="loggingOut()"`.
- A `--color-panel-glass` menu panel with "Witaj, {name}", h1, and a subtitle from the i18n function `subtitle(maxHp, deckSize)`. The numbers come from a frontend `RULES` constant in `game/rules.ts` that mirrors `MatchRules` and carries a comment naming the Java source (decided in planning).
- `<nav aria-label>` with `routerLink="/new-match"` `.btn-primary .btn-lg` (testers accent) and, in Phase 6, "Zasady gry".
- The logout failure renders `app-notice kind="danger"`.
- `lobby.spec.ts` lookups that depend on the first `button`/`a` (`:100,131,132`) change to named lookups. The avatar, welcome, logout and error tests keep their meaning.
- New i18n keys: h1, subtitle function, nav label, provider names and the user-chip label.

#### 3. PvP screens header

**File**: `frontend/src/app/play-friend/*`, `frontend/src/app/join-match/*`

**Intent**: Phase 2 removed the shell header, which left `/play-friend` and `/join/:code` (added by the PvP merge after research) with no header or language switch. Decided after Phase 2.

**Contract**: Each screen gets its own simple header with `app-brand-mark size="md"`, `app-language-switch` and a `routerLink="/"` `.btn` back to the menu, built from tokens only. The screens' bodies are not restyled. Their specs are updated where the DOM changes.

### Success Criteria:

#### Automated Verification:

- Sign-in and lobby specs pass: `cd frontend && npx ng test --watch=false --include src/app/sign-in/sign-in.spec.ts --include src/app/lobby/lobby.spec.ts`
- Full frontend suite passes: `cd frontend && npx ng test --watch=false`
- Production build passes without a component style budget warning: `cd frontend && npm run build`
- No hard-coded values in these views: `! grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|-?[0-9.]+(px|rem)' frontend/src/app/sign-in/sign-in.css frontend/src/app/lobby/lobby.css`

#### Manual Verification:

- At 1440×900, `/sign-in` and `/` match `Login.dc.html` (minus the cards) and `Main.dc.html` side by side, in PL and EN
- Each sign-in notice (`?error`, `?unavailable`, `?logout`) shows its tint, and a screen reader announces it
- Sign-in with GitHub and Google, and sign-out, still work end to end

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 5: New match

### Overview

Build `/new-match` from `FactionSelect.dc.html` with click-to-start tiles and showcase cards.

### Changes Required:

#### 1. Faction select view

**File**: `frontend/src/app/new-match/new-match.{html,css,ts,spec.ts}`

**Intent**: The artboard, with the tile as the action.

**Contract**:
- Layout:
  - background `[data-faction=neutral]` `--faction-bg`;
  - header: a `routerLink="/"` `.btn` "Menu" with chevron, an eyebrow, and h1 "Wybierz frakcję";
  - `<nav aria-label>` with a 2-column grid;
  - a footer hint.
- Each faction is a `<button type="button" class="faction-tile" [attr.data-faction]="f.id">` named "Zagraj jako {name}". It has:
  - a 3px `--faction-accent` border, `--radius-panel` corners, `--shadow-tile`, and `--faction-bg` under a gradient built from tokens;
  - the name in the accent and a "Zagraj" pill;
  - the description and keyword chips;
  - the deck line;
  - `app-card variant="full"` for `showcase[0]`, and `variant="compact"` for `showcase[1..2]`.
- Click calls the existing `start(factionId)` path. `selectedFactionId`, radios, legend and Start button are removed.
- While `starting()`, all tiles are `disabled` and the clicked tile's pill shows a "Rozpoczynanie…" label.
- `startFailed` re-enables the tiles and shows `app-notice kind="danger"`.
- The language-change refetch with cancellation stays (`new-match.ts:42-46`, spec `:250-254`).
- The showcase cards inside a tile are `aria-hidden`, because the button's name carries the action. Nothing inside the button is focusable or interactive. This follows the board's precedent of `app-card` inside `button.card-action` (prod-ui plan.md:393).
- `new-match.spec.ts`: radio, legend and Start lookups (`:96,103,212-237,274-276`) become tile lookups by accessible name. New tests cover: click starts the match with that faction id; tiles disabled while starting; failure re-enables them; showcase cards render with the right `cardId`s.
- New i18n keys: eyebrow, play label, `playAs(name)`, deck line, footer hint, starting label, menu.

### Success Criteria:

#### Automated Verification:

- New-match spec passes: `cd frontend && npx ng test --watch=false --include src/app/new-match/new-match.spec.ts`
- Full frontend suite passes: `cd frontend && npx ng test --watch=false`
- Production build passes without a component style budget warning: `cd frontend && npm run build`
- No hard-coded values in the view: `! grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|-?[0-9.]+(px|rem)' frontend/src/app/new-match/new-match.css`

#### Manual Verification:

- At 1440×900, `/new-match` matches `FactionSelect.dc.html`, in PL and EN, with real card art in the showcase
- One click on a tile starts a match as that faction; a keyboard user can Tab to a tile and press Enter
- At 1280×720 nothing is clipped

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 6: Rules screen

### Overview

Add `/rules` from `Rules.dc.html`, fed by `GET /api/rules`, and link it from the lobby.

### Changes Required:

#### 1. Rules view

**File**: `frontend/src/app/rules/rules.{ts,html,css,spec.ts}` (new), `app.routes.ts`

**Intent**: The rules page drawn on the canvas, with numbers and definitions from the engine.

**Contract**:
- Route `{ path: 'rules', component: Rules, canActivate: [authGuard] }`.
- Layout:
  - `BgNeutral` ground;
  - header with h1 "Zasady gry" and `routerLink="/"` `.btn` "Wróć do menu";
  - three `--color-panel-glass` panels (`--radius-zone`), each with `h2` titles:
    1. Goal and Your turn: an ordered list built from i18n functions taking `RulesView` numbers;
    2. Card anatomy: `app-card variant="full"` from `exampleCard`, the numbered legend, and the events note;
    3. Keywords: `dl` from `keywords`, and the damage-reset note.
- `GameService.rules()` is re-fetched on language change, with cancellation like new-match.
- The view tracks loading and error itself.
- Rule numbers render from the response only; the SPA has no literal rule numbers here.

#### 2. Lobby link

**File**: `frontend/src/app/lobby/lobby.{html,spec.ts}`

**Intent**: The Main artboard's secondary nav entry.

**Contract**: `routerLink="/rules"` `.btn-secondary .btn-md` "Zasady gry" after "Nowa partia". The spec asserts its href.

#### 3. i18n

**File**: `frontend/src/app/i18n/messages.ts`, `pl.ts`, `en.ts`

**Intent**: Rules copy from `Rules.dc.html` / `RulesEn.dc.html`, with numbers as function parameters.

**Contract**: New `rules` section in `Messages` with both translations.

### Success Criteria:

#### Automated Verification:

- Rules spec covers: request on init and on language change, panels rendered from the response (numbers, keywords, example card id), error state, and the back link href: `cd frontend && npx ng test --watch=false --include src/app/rules/rules.spec.ts`
- Full frontend suite passes: `cd frontend && npx ng test --watch=false`
- Production build passes without a component style budget warning: `cd frontend && npm run build`
- No hard-coded values in the view: `! grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|-?[0-9.]+(px|rem)' frontend/src/app/rules/rules.css`

#### Manual Verification:

- At 1440×900, `/rules` matches `Rules.dc.html` in PL and EN, and every number matches `MatchRules`
- "Zasady gry" in the lobby opens `/rules`, and "Wróć do menu" returns; signed out, `/rules` redirects to sign-in

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 7: States and visual gate

### Overview

Cover the 7-state matrix on the four screens (charge 5) and pin them with a Playwright screenshot spec.

### Changes Required:

#### 1. State looks

**File**: `new-match.*`, `rules.*`, `lobby.*`, `sign-in.*`, `frontend/src/styles.css`

**Intent**: The states the artboards don't draw, built from tokens.

**Contract**:
- loading: new-match and rules show a `role="status"` "Ładowanie…" with the board's `.loading` pulse look, lifted into `styles.css` as a shared class and respecting `prefers-reduced-motion`. New-match distinguishes loading from loaded-empty with an explicit state signal, not `factions().length`.
- empty: a loaded `[]` on new-match shows an empty-state text (new i18n key) inside the grid area. This is not an empty grid.
- error: load and start failures on new-match, the rules load failure and the lobby logout failure render `app-notice kind="danger"` (`role="alert"`).
- disabled: tiles while starting, and logout while logging out, use the `.btn*` disabled look.
- hover and focus-visible: the token hover on every `.btn*` and tile, and the global ring.

#### 2. Screenshot spec

**File**: `frontend/e2e/screens.spec.ts` (new), `frontend/e2e/mock-api.ts` (new, or split from `mock-match.ts`), `frontend/e2e/fixtures/*.json`

**Intent**: The 10x-ui visual gate for the four screens.

**Contract**:
- A `mockSignedIn(page)` helper routes `**/api/me` to the exported `signedInPlayer`. Fixtures cover `/api/factions` (two factions with showcase), `/api/rules`, and `POST /api/logout`. Card art goes through to the built files, as in prod-ui Phase 8.
- States per viewport (`chromium-1440x900`, `chromium-1280x720`):
  - sign-in: default, loginFailed, serverUnavailable, loggedOut;
  - lobby: default with avatar, no avatar, logout error;
  - new-match: default, loading (never-answering route), empty, load error, starting, tile focus-visible, tile hover;
  - rules: default, loading, load error.
- Baselines are generated with `npm run e2e:linux -- --update-snapshots` under `e2e/__screenshots__/screens.spec.ts/`.
- `match-board.spec.ts` keeps working with `mockMatch`, unchanged in behaviour.

#### 3. Matrix record

**File**: `context/changes/ui-remaining-screens/state-matrix.md` (new)

**Intent**: The definition of done for 10x-ui: each cell is shown or marked N/A with a reason.

**Contract**:
- One table with screens as rows and the 7 states as columns. Each cell names its screenshot, or gives the N/A reason (for example "sign-in: no loading — no request").
- It notes mobile as N/A (`prd.md:135`).

### Success Criteria:

#### Automated Verification:

- Frontend tests pass: `cd frontend && npx ng test --watch=false`
- Production build passes without a component style budget warning: `cd frontend && npm run build`
- Screenshot suites pass against committed baselines (board + screens): `cd frontend && npm run e2e`
- Hard-coded-value scan on all four views is clean: `! grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(|-?[0-9.]+(px|rem)' frontend/src/app/sign-in/*.css frontend/src/app/lobby/*.css frontend/src/app/new-match/*.css frontend/src/app/rules/*.css`
- CI e2e job is green on the PR

#### Manual Verification:

- `state-matrix.md` has every cell shown or N/A with a reason, and each screenshot matches its cell
- Muted text on `--color-panel-glass` and `--color-ground` has at least 4.5:1 contrast (DevTools)
- Baselines at 1440×900 compared side by side with the four artboards

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Testing Strategy

### Unit Tests:

- Backend:
  - `/api/factions` keywords and showcase (pl/en);
  - `/api/rules` values equal to `MatchRules`, plus all keywords and the example card;
  - 401 when signed out;
  - catalog rejects a bad showcase id.
- Frontend pieces: `app-notice` roles per kind; `app-brand-mark` sizes; language switch `aria-pressed` (kept).
- Sign-in: notice kind per query param, and the two OAuth links.
- Lobby: user chip with and without avatar, provider label, subtitle numbers, logout disabled and error, the nav hrefs `/new-match` and `/rules`.
- New-match: tile click starts the match; disabled while starting; failure re-enables; loading vs empty vs error; showcase card ids; refetch cancellation (kept).
- Rules: rendered from the response, refetch on language change, error.
- Shell: no header, outlet present.

### Integration Tests:

- Playwright `screens.spec.ts`: 17 states × 2 viewports with mocked API.
- `match-board.spec.ts`: 15 states × 2 viewports re-pinned once in Phase 3.

### Manual Testing Steps:

1. Signed out, open `/`. Get redirected to `/sign-in`, then try `?error`, `?unavailable` and `?logout`.
2. Sign in with GitHub. Check the lobby header chip, then open Rules and come back.
3. Start a match by clicking a faction tile, using the keyboard only. Play a turn, exit to the menu, and sign out.
4. Switch PL/EN on each screen and check the copy and numbers.
5. Resize to 1280×720 and check that nothing clips.

## Performance Considerations

The component style budget (4 kB warn / 8 kB error) is the hard limit. Shared looks live in `styles.css`,
so screen stylesheets stay small. Lobby adds no request: its subtitle numbers come from the frontend
`RULES` mirror. Rules and new-match each make one GET per language change, cancelled on switch.

## Migration Notes

The API change is additive: new fields on `FactionSummary`, plus a new endpoint. An older SPA build keeps working.
The `fullscreen` route data is removed together with its only reader.

## References

- Research: `context/changes/ui-remaining-screens/research.md`
- Design canvas: https://claude.ai/artifact/UDTNmTGxfcCzaZ4v1yyd5t: `Login`, `Main`, `FactionSelect`, `Rules` (+ `*En`) `.dc.html`
- prod-ui: `context/archive/2026-11-22-prod-ui/plan.md`, `design-reference.md`
- Tokens: `frontend/src/styles.css`; board buttons: `match-table.css:187-217,272-283`, `board-overlay.css:69-82`
- Data: `MatchController.java:52-56,134`, `MatchView.java:248-254`, `game/AbilityKeyword.java:44-53`, `game/MatchRules.java:16-37`
- Lessons: `context/foundation/lessons.md` (all backend under `/api`)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Backend data

#### Automated

- [x] 1.1 Backend tests pass: `./mvnw -B verify` — a69b34c
- [x] 1.2 Frontend tests pass: `cd frontend && npx ng test --watch=false` — a69b34c
- [x] 1.3 Production build passes: `cd frontend && npm run build` — a69b34c

#### Manual

- [x] 1.4 `GET /api/factions` shows keywords and three showcase cards per faction, and `GET /api/rules` shows the rule numbers, five keywords and `tst-manual`

### Phase 2: Global layer and shared pieces

#### Automated

- [x] 2.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 2e6a6cb
- [x] 2.2 Production build passes without a component style budget warning — 886862a (warning cleared by p3)
- [x] 2.3 Board screenshot suite still passes: `cd frontend && npm run e2e` — 2be6e4e (verified with the p3 re-pinned baselines)
- [x] 2.4 No hex literal in the new pieces — 2e6a6cb

#### Manual

- [x] 2.5 Sign-in, lobby and new-match render dark with the body font, and Tab shows the token focus ring on every control
- [x] 2.6 No route shows the old shell header

### Phase 3: Board on the shared buttons

#### Automated

- [x] 3.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — 886862a
- [x] 3.2 Production build passes without a component style budget warning — 886862a
- [x] 3.3 No base-button duplicates remain — 886862a
- [x] 3.4 Board screenshot suite passes against re-pinned baselines: `cd frontend && npm run e2e` — 2be6e4e

#### Manual

- [x] 3.5 The diff report before re-pinning shows changes only on buttons, each listed in the commit message
- [x] 3.6 A full match plays as before with mouse and keyboard

### Phase 4: Sign-in and lobby

#### Automated

- [x] 4.1 Sign-in and lobby specs pass — 124b02a
- [x] 4.2 Full frontend suite passes: `cd frontend && npx ng test --watch=false` — 124b02a
- [x] 4.3 Production build passes without a component style budget warning — 886862a (warning cleared by p3)
- [x] 4.4 No hard-coded values in sign-in and lobby CSS — 124b02a

#### Manual

- [x] 4.5 At 1440×900, `/sign-in` and `/` match `Login.dc.html` (minus the cards) and `Main.dc.html`, in PL and EN
- [x] 4.6 Each sign-in notice shows its tint and is announced by a screen reader
- [x] 4.7 Sign-in with GitHub and Google, and sign-out, still work end to end

### Phase 5: New match

#### Automated

- [x] 5.1 New-match spec passes — d09bf07
- [x] 5.2 Full frontend suite passes: `cd frontend && npx ng test --watch=false` — d09bf07
- [x] 5.3 Production build passes without a component style budget warning — 886862a (warning cleared by p3)
- [x] 5.4 No hard-coded values in new-match CSS — d09bf07

#### Manual

- [x] 5.5 At 1440×900, `/new-match` matches `FactionSelect.dc.html` in PL and EN, with real card art
- [x] 5.6 One click on a tile starts a match as that faction, and keyboard Tab + Enter works
- [x] 5.7 At 1280×720 nothing is clipped

### Phase 6: Rules screen

#### Automated

- [x] 6.1 Rules spec covers request, rendering from the response, refetch, error and back link — 431f8d8
- [x] 6.2 Full frontend suite passes: `cd frontend && npx ng test --watch=false` — 431f8d8
- [x] 6.3 Production build passes without a component style budget warning — 886862a (warning cleared by p3)
- [x] 6.4 No hard-coded values in rules CSS — 431f8d8

#### Manual

- [x] 6.5 At 1440×900, `/rules` matches `Rules.dc.html` in PL and EN, and every number matches `MatchRules`
- [x] 6.6 Lobby "Zasady gry" opens `/rules`, "Wróć do menu" returns, and signed out it redirects to sign-in

### Phase 7: States and visual gate

#### Automated

- [x] 7.1 Frontend tests pass: `cd frontend && npx ng test --watch=false` — a7b1720
- [x] 7.2 Production build passes without a component style budget warning — a7b1720
- [x] 7.3 Screenshot suites pass against committed baselines: `cd frontend && npm run e2e` — a7b1720
- [x] 7.4 Hard-coded-value scan on all four views is clean — a7b1720
- [x] 7.5 CI e2e job is green on the PR — a7b1720 (PR #6)

#### Manual

- [x] 7.6 `state-matrix.md` has every cell shown or N/A with a reason, and each screenshot matches its cell — a7b1720
- [x] 7.7 Muted text on `--color-panel-glass` and `--color-ground` has at least 4.5:1 contrast — a7b1720
- [x] 7.8 Baselines at 1440×900 compared side by side with the four artboards — a7b1720
