---
date: 2026-11-23T20:52:28+01:00
researcher: Claude (Opus 5.5)
git_commit: f26f390559d9db9fd0de45d89adbd74824aea966
branch: main
repository: ITCardBrawl
topic: "Bring sign-in, lobby and new-match (plus the app shell) onto the prod-ui design system, using the same design sources as prod-ui"
tags: [research, ui, design-system, sign-in, lobby, new-match, app-shell, 10x-ui]
status: complete
last_updated: 2026-11-23
last_updated_by: Claude (Opus 5.5)
---

# Research: Remaining screens on the prod-ui design system

**Date**: 2026-11-23T20:52:28+01:00
**Researcher**: Claude (Opus 5.5)
**Git Commit**: f26f390559d9db9fd0de45d89adbd74824aea966
**Branch**: main
**Repository**: ITCardBrawl

## Research Question

prod-ui (archived `context/archive/2026-11-22-prod-ui/`) restyled only `/match`. What does it take to
bring `/sign-in`, `/` (lobby), `/new-match` and the app shell onto the same design system, using the
same sources prod-ui used (design canvas, `design-reference.md`, tokens in `frontend/src/styles.css`)?
Output: the 10x-ui charge list plus the facts `/10x-plan` needs.

## Summary

- **The canvas draws all three screens.** Apart from the board, the prod-ui canvas
  (https://claude.ai/artifact/UDTNmTGxfcCzaZ4v1yyd5t, version `1795462416-08a6`) holds
  `Login.dc.html`, `Main.dc.html` and `FactionSelect.dc.html` (plus EN twins, `Result.dc.html`,
  `Rules.dc.html`). prod-ui read only `Board`, `Card` and `Bg*` (`design-reference.md:5`,
  `research.md:26,32`), so no repo doc records these three artboards. They are summarised under
  *Design: the three artboards* below.
- **None of the five targets reads a token today.** Lobby, sign-in, new-match, `app.css` and
  `language-switch.css` hold 0 `var(--…)` references and 0 imports from `ui/` (pre-audit grep,
  2026-11-23). `styles.css:4-5` keeps `body` unstyled on purpose, and the focus ring is scoped to
  `app-match-table` (`styles.css:106-113`).
- **Every needed look already exists on the board**, built from tokens, but in **component-scoped**
  stylesheets: base button `match-table.css:187-198` (duplicated at `board-overlay.css:69-78`), primary
  `match-table.css:200-207`, link-button `.exit`/`.play-again` `match-table.css:272-283`, panel
  `status-panel.css:6-15`, error `.message` `match-table.css:182-185`, loading `board-skeleton.css:12-54`.
  To reuse them they must be lifted into `styles.css` or a shared `ui/` component.
- **The designs go beyond a restyle in four places**, and these are product decisions for planning (see
  *Open Questions*):
  1. each screen owns its header, so there is no shared shell header;
  2. FactionSelect starts the match by clicking a faction tile, with no radio and no Start button;
  3. FactionSelect shows per-faction keywords and showcase cards, which `FactionSummary` does not carry;
  4. Login shows three decorative full cards on a page the visitor sees before signing in.

## Detailed Findings

### Design: the three artboards (canvas `project/*.dc.html`, 1440×900)

All three use the same values as the board's tokens, with a few new ones (marked **new**).

**Login** (`Login.dc.html`), mapped to `/sign-in`:
- **Layout:** a split screen.
  - **Left (800px, `aria-hidden`):** the left half shows `BgDevelopers` and the right half `BgTesters`, with a 2px `#2A313C` divider between them. Three rotated full cards sit on top (Junior Developer `dev-junior`, Gumowa kaczka `neu-rubber-duck`, Przypadek brzegowy `tst-edge-case`), plus a "Developerzy vs Testerzy" pill pair in the faction accents.
  - **Right `<main>`:** background `#12151B` (**new**: it is neither `--color-panel` #12161c nor `--color-bg` #0b0d11), padding 32/64/40.
- **Language switch:** a top-right segmented control. It has a 1px `--color-border` border and radius 10. Each button is 48×44 and 600/14. The pressed button has bg `--color-border` and `--color-text`; the other one is transparent with `--color-text-muted`.
- **Brand mark:** a 56×56 tile, radius 14, bg `--color-raised-2`, showing "</>" in mono 600/20 in the developers accent. Next to it is the wordmark "ITCard" + "Brawl" in the testers accent, Space Grotesk 700/34.
- **Text:**
  - h1 "Gra karciana dla ludzi z IT", display 700/44, letter-spacing -0.02em.
  - Lead text, 18/1.5, `--color-text-secondary`.
  - Footnote about passwords, 14/1.5, `--color-text-muted`.
  - The h1, lead and footnote copy has no i18n key yet.
- **Notice:** `role="status"`, a 12-radius box tinted by kind. The tint is the accent at alpha 0.12 (**new**):
  - loginFailed uses danger;
  - serverUnavailable uses the testers orange;
  - loggedOut uses the developers blue.
  The design's notice texts match today's `signIn.*` keys.
- **Sign-in buttons:** each is 56 tall, radius 12, 600/17, with an icon.
  - GitHub is light: bg `#F0F3F6`, text `#1F2328` (**new**, no token).
  - Google uses `--color-raised` with a `--color-border-strong` border.

**Main** (`Main.dc.html`), mapped to `/` (lobby):
- **Background:** full-bleed, with `BgDevelopers` and `BgTesters` side by side and a scrim of `rgba(11,13,17,0.45)` over them.
- **Header:** owned by the screen, 56 tall. It holds:
  - the brand mark at 48×48 with a 28px wordmark;
  - the language switch, same as on Login;
  - a user chip: 44 tall, a radius-22 pill on `--color-raised`, with a 32px round avatar, the name (500/15) and "· GitHub" (13, muted);
  - "Wyloguj", an outlined link-style control: 44 tall, radius 10, `--color-text-secondary`.
- **Centre panel:** 560 wide, padding 48, radius 24 (**new**), bg `rgba(18,22,28,0.92)` (**new**), shadow `0 30px 80px rgba(0,0,0,.5)` (**new**). It holds:
  - "Witaj, …" in 16, muted;
  - h1 "Gotowy na kolejny sprint?", display 700/48;
  - the subtitle "Partia z komputerem · 30 HP · gotowa talia 30 kart · do 15 minut".
- **`<nav aria-label="Menu główne">`:**
  - **Primary "Nowa partia":** 68 tall, radius 14, testers-orange bg, `--color-on-accent`, display 700/24, with a play icon.
  - **Secondary "Zasady gry":** 56 tall, raised bg with `--color-border-strong` border, 600/18, linking to `Rules.dc.html`.

**FactionSelect** (`FactionSelect.dc.html`), mapped to `/new-match`:
- **Background:** `BgNeutral` full-bleed.
- **Header:**
  - a "Menu" back link: 44 tall, radius 10, raised, with a chevron;
  - an eyebrow "Nowa partia · przeciwko komputerowi": 13/600, 0.1em, uppercase, muted;
  - h1 "Wybierz frakcję", display 700/34.
- **`<nav aria-label="Wybierz frakcję, aby rozpocząć partię">`:** a 2-column grid. Each faction is an `<a aria-label="Zagraj jako {name}">` tile, and clicking the tile starts the match. Each tile has:
  - radius 20, a 3px border in the faction accent, and the faction background under a dark gradient;
  - the name in the accent at display 700/40;
  - a "Zagraj" pill in the accent;
  - the description, 17, secondary;
  - **keyword chips** (30 tall, radius 15);
  - the line "Gotowa talia 30 kart: karty frakcji + wspólne karty neutralne";
  - **one full card plus two compact cards** as a showcase. Developers show Tech Lead, Junior Developer and git push --force; Testers show QA Lead, Stażysta QA and Przypadek brzegowy.
- **Footer hint:** "Kliknij frakcję, żeby od razu zacząć. Komputer zagra drugą frakcją; …".

**Copy facts against the engine.** "30 HP" matches `MAX_HP = 30` (`game/MatchRules.java:21`). "talia 30 kart" matches
`DECK_SIZE = 30` (`MatchRules.java:16`). "do 15 minut" has no rule constant behind it; the turn limit is
45 s (`MatchRules.java:34`).

### Current screens and states

- **Sign-in** (`frontend/src/app/sign-in/`):
  - **Data:** no HTTP. Two plain links go to `/oauth2/authorization/github|google` (`sign-in.html:5-6`).
  - **Messages:** `messageKey` comes from the query params with priority `?error`, then `?unavailable`, then `?logout` (`sign-in.ts:19-31`). `?unavailable` is set by `auth.guard.ts:17`; `?logout` is set by `lobby.ts:31`.
  - **Rendering:** the message is a single `<p class="message">` for both errors and the logged-out info (`sign-in.html:1-3`), with no `role`.
- **Lobby** (`frontend/src/app/lobby/`):
  - **Data:** `user` comes from `AuthService.user` (`lobby.ts:19`). The `Player` type is `{provider: 'github'|'google', displayName, avatarUrl|null}` (`auth.service.ts:7-9`), so the design's "· GitHub" can come from `provider`.
  - **Avatar:** rendered only when `avatarUrl !== null` (`lobby.html:2-4`).
  - **Logout:** a `<button [disabled]="loggingOut()">` (`lobby.html:10`) that calls `POST /api/logout`. On failure it shows `<p class="message">` (`lobby.html:12-14`).
  - **Missing:** there is no rules link and no Rules screen (`app.routes.ts:8-20`).
- **New-match** (`frontend/src/app/new-match/`):
  - **Data:** `GET /api/factions` returns `FactionSummary {id, name, description}` (`game/match.ts:3-7`, `MatchController.java:53-56,134`). It is re-fetched on every language change (`new-match.ts:42-46`).
  - **Markup:** radio inputs plus a Start button, which is disabled until a faction is chosen, while factions are empty, and while starting (`new-match.html:3-22`).
  - **Loading:** no loading state. `factions` starts as `[]` (`new-match.ts:23`), so "loading" and "loaded empty" look the same: a fieldset with only its legend.
  - **Empty state:** no text and no i18n key for an empty list.
  - **Errors:** `loadFactions` and `startMatch` errors go to `<p class="message">` (`new-match.ts:27-37,57-63`).
- **App shell:**
  - `<header><h1>ItCardBrawl</h1><app-language-switch/></header>` renders unless the route has `data.fullscreen` (`app.html:1-6`, `app.ts:17-32`). Today only `/match` sets it (`app.routes.ts:13-17`).
  - On `/new-match` this produces **two `h1`s**: the shell's and the page's.
- **Language switch:** `div[role=group]` with two `button[aria-pressed][lang]` (`language-switch.html:1-8`). The pressed one is bold and underlined (`language-switch.css:6-9`).
- **Accessibility:** no `.message` in these screens has `role="alert"` or `role="status"`. The board's error does (`match-table.html:153,452`).

### DOM contracts pinned by specs (what a restyle must keep or update)

- **`sign-in.spec.ts`:**
  - exactly 2 `<a>`, the GitHub href then the Google href (`:44-48`). A third link (for example a brand link) breaks this;
  - the link texts (`:49-50,83-84`);
  - `.message` absent when there is no query param (`:74`).
- **`lobby.spec.ts`:**
  - the first `img` is the avatar (`:53,62`);
  - the **first `button`** is logout (`:100,132`);
  - the **first `a`** is "New match" (`:131`);
  - the "Nowa partia" link has `href` `/new-match` (`:118-121`).
  - Moving the language switch into the screen's header, before logout, breaks the first-button lookups.
- **`new-match.spec.ts`:**
  - `input[type=radio]` count and `[value]` clicks (`:96,103,235,274`);
  - the first `button` is Start (`:214,230,237,276`);
  - `h1` and `legend` text (`:212-213,229`);
  - the first `a` is "Back to lobby" (`:215`);
  - 3 requests with 2 cancelled on rapid language switches (`:250-254`).
  - The design's tile-click flow removes the radios, the Start button and the legend, so this spec would need rewriting.
- **`app.spec.ts`:**
  - `header > h1` "ItCardBrawl" (`:44-45,64`);
  - `header app-language-switch button` texts `['PL','EN']` (`:46-47`);
  - no header on `/match` (`:59`);
  - `match` route data `toEqual({fullscreen:true})` (`:52`).
- **`language-switch.spec.ts`:** `[role=group]` `aria-label`, and the button texts and `aria-pressed` (`:28-39`).

### Reusable board patterns (all token-based, all component-scoped)

| Look | Where | Values |
|---|---|---|
| Page ground | `match-table.css:7-13` (`:host`) | bg `--color-bg`, `--color-text`, `--font-body` |
| Base button | `match-table.css:187-198`, copy at `board-overlay.css:69-78` | 44px, border `--color-border`, `--radius-card-compact`, bg `--color-raised` |
| Primary | `match-table.css:200-207` | 48px, bg `--color-text`, `--color-on-accent`, display 18/700; no hover rule |
| Link-button | `match-table.css:272-283` | bg `--color-panel`, `--color-link` → `--color-link-hover` |
| Panel | `status-panel.css:6-15` | `--space-3 --space-4`, border `--color-border`, `--radius-zone`, bg `--color-panel` |
| Faction surface | `match-table.css:84-86`, `status-panel.html:1` | `[data-faction]` + `--faction-bg` / `--faction-accent` |
| Error | `match-table.css:182-185` | `.message` 700, `--color-danger`, `role="alert"` in markup |
| Loading | `board-skeleton.css:12-54` | `.loading` pulse, off under `prefers-reduced-motion`; the skeleton shape itself is board-specific |
| Focus | `styles.css:110-113` | 3px `--color-focus` outline, offset 3, scoped to `app-match-table` |

The token file has no font-size, font-weight, control-height or transition tokens. The board uses
literal 11/12/16/18/28px and 40/44/48px heights (prod-ui worker scan of `match-table.css`,
`status-panel.css`, `board-overlay.css`).

### Card component reuse

`app-card` (`ui/card/card.ts:22-48`) requires `cardId`, `faction`, `type`, `name` and `cost`. It always requests
`/media/cards/<cardId>.webp` (`card.ts:55`). It can render the Login and FactionSelect showcase cards, but
only with real card data: there is one art file per card id in `frontend/public/media/cards/` (31 files,
including `dev-junior`, `neu-rubber-duck`, `tst-edge-case`, `dev-tech-lead`, `dev-force-push`,
`tst-qa-lead`, `tst-intern`). `/media/**` is public (`SecurityConfig.java:27`, prod-ui plan.md:67-69);
`/api/**` is not (lesson in `context/foundation/lessons.md`). `AGENTS.md:39` requires cards to be rendered with
`ui/card` ("No per-screen card markup").

### Visual gate harness

- **Config:** Playwright projects `chromium-1440x900` and `chromium-1280x720`, with `locale: 'pl-PL'` (`frontend/playwright.config.ts`).
- **Baselines:** Linux-only, under `e2e/__screenshots__/<spec>/` (`frontend/.gitignore:33-38`). They are regenerated with `npm run e2e:linux -- --update-snapshots` (`package.json:11`).
- **CI:** runs in the Playwright container (`.github/workflows/ci.yml:72-113`).
- **Mocks:** `mockMatch` mocks `/api/me` with the exported `signedInPlayer` (`e2e/mock-match.ts:6-10,23-33`), but it requires a match. No spec covers a page other than `/match` today. A new spec can route `**/api/me`, `**/api/factions` and `POST **/api/logout` directly. The helpers in `match-board.spec.ts` (never-answering route for loading at `:291`, `status:500` for errors at `:302`) show the pattern. Its `snap` helpers are file-local.
- **Budgets and fonts:** the component style budget is 4 kB warn / 8 kB error (`frontend/angular.json`). All fonts already load globally (`frontend/src/index.html:9-11`).

## Charges

Each charge has a file and line and its user impact. All five are addressed by the plan unless
`/10x-plan` defers them with a reason.

1. **Accidental architecture: the global layer opts these screens out.**
   - *Evidence:* `frontend/src/styles.css:4-5` ("Body stays unstyled on purpose") and `styles.css:110` (focus ring scoped to `app-match-table`).
   - *Impact:* going from lobby to board jumps from a white browser-default page to the dark board, and keyboard focus has two different looks.
   - *Fix direction:* dark ground, body font and focus ring move to the global layer, which the board already matches.
2. **Accidental architecture: the shell header doesn't match the designs.**
   - *Evidence:* `app.html:1-6` puts `<h1>ItCardBrawl</h1>` above every non-board route. The canvas gives each screen its own header (brand on Login and Main, back link plus title on FactionSelect), and `/new-match` ends up with two `h1`s.
   - *Impact:* the brand competes with the page title, and screen readers get two top-level headings.
   - *Fix direction:* see Open Question 1.
3. **Missing shared component: no button or link primitive outside the board.**
   - *Evidence:* `lobby.html:8,10`, `new-match.html:20,28`, `sign-in.html:5-6` are browser-default `<a>`/`<button>`, and the board's button exists twice in component CSS (`match-table.css:187-198`, `board-overlay.css:69-78`).
   - *Impact:* the main actions (New match, Sign in with GitHub) read as plain hyperlinks, and a disabled Start button looks like an enabled one.
   - *Fix direction:* one shared button/link-button style (primary, secondary, ghost) in `styles.css` or `ui/`. The board adopts it in place of its two copies only if the plan includes that.
4. **Missing tokens: literal spacing, sizes and new design values.**
   - *Evidence:* `new-match.css:3,8,13`, `sign-in.css:3`, `app.css:5`, `language-switch.css:3`, `lobby.css:2-3` (8 literals). The artboards add values with no token: `#12151B` ground, the GitHub light button `#F0F3F6`/`#1F2328`, notice tints at 0.12 alpha, panel radius 24, scrim 0.45, menu-panel bg and shadow, and heading sizes 34/44/48.
   - *Impact:* without tokens, each screen hard-codes its own spacing and type sizes, and they drift from the board and from each other.
   - *Fix direction:* add role-named tokens for the new values, with the source line recorded next to them (as `styles.css:2-3` does for prod-ui).
5. **Missing states: no loading, empty or announced errors.**
   - *Evidence:* `new-match.ts:23` (`[]` serves as both loading and empty); `new-match.html` has no empty text; `.message` in `sign-in.html:2`, `lobby.html:13`, `new-match.html:25` has no `role`.
   - *Impact:* a slow or empty factions response shows a blank screen, and errors aren't announced to screen readers.
   - *Fix direction:* the 7-state matrix in the states phase: loading status, empty text (new i18n key), `role="alert"` for errors and `role="status"` for the logged-out info, as in the Login design.

## Code References

- `frontend/src/styles.css:1-113`: the token layer, faction sets, `.sr-only` and the scoped focus ring
- `frontend/src/app/app.html:1-8`, `app.ts:17-32`, `app.routes.ts:8-20`: the shell header and the fullscreen route flag
- `frontend/src/app/sign-in/sign-in.{ts,html,css}`: query-param messages and the two OAuth links
- `frontend/src/app/lobby/lobby.{ts,html,css}`: welcome text, avatar, new-match link and logout
- `frontend/src/app/new-match/new-match.{ts,html,css}`: faction radios, Start, errors and language refetch
- `frontend/src/app/i18n/messages.ts:5-30`: `shell`, `signIn`, `lobby` and `newMatch` keys (pl.ts:17-42, en.ts:4-29)
- `frontend/src/app/auth.service.ts:7-9`: `Player.provider` for the user chip
- `frontend/src/app/game/match.ts:3-7`, `MatchController.java:53-56,134`: the `FactionSummary` contract
- `frontend/src/app/match-table/match-table.css:7-13,182-217,272-283`: board button, link and error looks
- `frontend/src/app/match-table/status-panel/status-panel.css:6-15`: the panel surface
- `frontend/e2e/mock-match.ts:6-33`, `frontend/playwright.config.ts`: the screenshot harness
- `AGENTS.md:35-41`: the UI rules section to extend

## Architecture Insights

- The contract variant is an **existing design system**: extend `styles.css` and `ui/`, and don't start a second palette.
- Tokens are role-named. Faction looks come only from `data-faction` plus `--faction-*`.
- Styles stay component-scoped, under a 4 kB per-component budget. Shared looks therefore belong in `styles.css` (as `.sr-only` and the focus ring already do) or in a `ui/` component, not copied into each screen.
- Following the board's design, each screen owns its full viewport. The board does this with `data: { fullscreen: true }`.

## Historical Context (from prior changes)

- `context/archive/2026-11-22-prod-ui/plan.md:76-77`: these screens were explicitly left as follow-ups that "inherit the tokens"; `body` was left unstyled so they would stay unchanged. **Still accurate.**
- `prod-ui/plan.md:276` and `:804`: "Lobby, new-match and sign-in look unchanged" was a manual check that passed. **Still accurate.**
- `prod-ui/change.md:21`, `styles.css:105-109`: the focus ring was scoped because "the light screens would hide a near-white ring". **Partly superseded:** this change gives those screens a dark ground, which removes the reason for the scoping.
- `prod-ui/design-reference.md:3-5`: the canvas title includes "Main menu", but only Board and Card were read. **Partial record:** Login, Main and FactionSelect exist, and they were first read in this research.
- `prod-ui/plan.md:85` (no new npm deps beyond Playwright) and `:76` (mobile N/A, `prd.md:135`). Both still apply.

## Related Research

- `context/archive/2026-11-22-prod-ui/research.md`: board charges C1–C5 and the token derivation
- `context/archive/2026-11-22-prod-ui/design-reference.md`: board design values

## Open Questions

Product and scope decisions for `/10x-plan`. Each changes contracts or specs.

1. **Shell header.** In the designs each screen has its own header: brand plus language switch plus user chip on Main, language switch only on Login, back link plus title on FactionSelect. The options are:
   - (a) mark every route `fullscreen` and drop the shell header, rewriting `app.spec.ts:44-48,64`;
   - (b) keep a shared shell header restyled as the Main header, which differs from the Login and FactionSelect artboards.
2. **FactionSelect interaction.** The design starts the match when a tile is clicked: no radios, no Start button. Today it is radio, then Start (`new-match.html:3-22`). Choosing the design means rewriting the `new-match.spec.ts` lookups (`:96,103,214-276`) and keeping the cancel-on-language-switch behaviour.
3. **Faction showcase data.** The keyword chips and the 1 full + 2 compact cards per faction are not in `FactionSummary` (`match.ts:3-7`). The options are:
   - (a) extend the backend with showcase card ids and keywords;
   - (b) leave the showcase out for v1, keeping name, description, accent and background.
   Hard-coding card data in the SPA would conflict with "no per-screen card markup" (`AGENTS.md:39`) and with the API owning card data.
4. **Login decoration.** The three full cards appear before sign-in, but card data is behind `/api/**`, which needs auth (`lessons.md`), while art under `/media/**` is public. The options are:
   - (a) drop the decorative cards and keep the faction backgrounds and pills;
   - (b) a public endpoint, which needs a security decision under the lesson;
   - (c) art-only decoration without `app-card`.
5. **"Zasady gry" / Rules screen.** Main links to a Rules artboard, but no route exists. Out of scope unless chosen; the plan should say whether the link is omitted.
6. **New copy.** The Login h1, lead and footnote, the Main h1 and subtitle, and the FactionSelect eyebrow, deck line and footer hint need pl and en keys (`AGENTS.md:9`). The EN artboards (`*En.dc.html`) hold the English copy; they were not read yet. "do 15 minut" has no rule constant behind it, so the plan should decide whether to keep it.
7. **GitHub light button.** `#F0F3F6`/`#1F2328` is the only light surface in the system. Decide whether to add it as a token pair (for example `--color-brand-github` and `--color-on-brand-github`) or use the standard secondary button.
8. **Board adoption of the shared button.** Whether the board's two button copies switch to the new shared style in this change, which would change the board screenshot baselines, or later.
9. **Mobile.** N/A per `prd.md:135`. Desktop 1440×900 and 1280×720 only, as in prod-ui.
