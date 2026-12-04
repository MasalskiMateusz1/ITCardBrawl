# Remaining screens on the prod-ui design system: plan brief

> Full plan: `context/changes/ui-remaining-screens/plan.md`
> Research: `context/changes/ui-remaining-screens/research.md`

## What & Why

prod-ui gave `/match` a full design system: tokens, `ui/card`, a dark board and a screenshot gate. It left
sign-in, lobby and new-match as browser-default pages. Going from the menu to the board is a jump from a
white page to a dark game. This change rebuilds those screens from the artboards already on the prod-ui
canvas, adds the Rules screen drawn there, and moves the board onto the same shared buttons.

## Starting Point

The canvas has `Login`, `Main`, `FactionSelect` and `Rules` artboards (PL + EN), and prod-ui never read
them. The three existing screens read 0 tokens. The shell renders its own header on every non-board
route. The factions API returns only id, name and description, and there is no rules endpoint.

## Desired End State

Every screen is dark, token-built and matches its artboard at 1440×900, with no clipping at 1280×720.
- Sign-in has the split layout and a typed notice.
- The lobby is a menu with a user chip, "Nowa partia" and "Zasady gry".
- New-match is a grid of faction tiles that start a match on click and show real showcase cards.
- `/rules` explains the game with numbers from the engine.

Loading, empty and error states are visible and announced. Playwright pins all of them.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Scope | All screens in one change | Each screen is tiny and they share the shell; this goes against 10x-ui's one-view rule, which was accepted | Plan (10x-ui) |
| Design source | Canvas artboards `Login`/`Main`/`FactionSelect`/`Rules` | Same canvas as prod-ui, with finished designs for these exact screens | Research |
| Shell | Screens own headers; shell header removed | Matches all artboards and fixes the double `h1` | Plan |
| Start flow | Click a faction tile to start | As designed: one click instead of radio + Start | Plan |
| Showcase | Extend `GET /api/factions` with keywords + 3 card faces | Card data stays backend-owned and renders with real art | Plan |
| Login art | Backgrounds + pills, no cards | Card data needs auth, and no public endpoint is added (lessons) | Plan |
| Rules screen | Build `/rules` (signed-in) in this change | Completes the Main menu as drawn | Plan |
| Rules data | New `GET /api/rules` (constants, keywords, example card) | Numbers and definitions come from the engine | Plan |
| Lobby subtitle | Numbers via a frontend `RULES` mirror, "15 min" dropped | No extra request on lobby; no unenforced claim | Plan |
| Board buttons | Migrate to shared `.btn*` now, re-pin baselines | One button system; the delta is reviewed and explained | Plan |
| GitHub button | New provider token pair | Matches the artboard with no literals | Plan |
| Visual gate | Per-screen states × 2 viewports + re-pinned board | Every 7-state cell is shown or marked N/A | Plan |

## Scope

**In scope:**
- Global dark ground and focus ring.
- New tokens.
- `.btn*` classes, `ui/brand-mark`, `ui/notice` and the segmented language switch.
- Shell header removal.
- Sign-in, lobby and new-match rebuilds.
- The new `/rules` screen.
- The factions API extension and `/api/rules`.
- Board button migration.
- `screens.spec.ts`, the state matrix and the `AGENTS.md` UI rule.

**Out of scope:**
- Login decorative cards.
- A Result screen (game over stays the board overlay).
- "do 15 minut".
- Mobile.
- A public Rules page.
- New npm deps.
- Self-hosted fonts.
- Other board restyling.

## Architecture / Approach

Data first: `factions.json` names the showcase cards and the rules example card. `MatchController` serves
`FactionSummary{…, keywords, showcase: CardFaceView[]}` and `RulesView` from `MatchRules` and
`AbilityKeyword`. Next comes the contract: `styles.css` gains the ground, focus ring, new tokens and `.btn*`
classes, and `ui/` gains the brand mark and notice. Then the pixels: each screen renders its artboard from
tokens and `app-card`. States and the Playwright gate come last.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Backend data | Showcase/keywords on factions, `GET /api/rules`, FE types | Catalog validation for showcase ids |
| 2. Global layer & shared pieces | Dark ground, ring, tokens, `.btn*`, brand mark, notice, no shell header, AGENTS.md rule | Global CSS leaking into the board (guarded by its baselines) |
| 3. Board on shared buttons | Duplicates removed, baselines re-pinned with the delta listed | A non-button delta slipping into the re-pin |
| 4. Sign-in & lobby | Login and Main artboards | Spec lookups tied to element order |
| 5. New match | Click-to-start tiles with showcase cards | Rewriting the spec while keeping refetch cancellation |
| 6. Rules screen | `/rules` from `/api/rules`, lobby link | Copy volume (pl + en) |
| 7. States & visual gate | Loading/empty/error states, `screens.spec.ts`, state matrix | About 34 new baselines to review |

**Prerequisites:** Docker for `npm run e2e:linux` (baseline regeneration). The EN copy is read from the `*En.dc.html` artboards.
**Estimated effort:** about 4–6 sessions across 7 phases. Phases 3 and 7 are mostly visual review.

## Open Risks & Assumptions

- The board button migration may move pixels beyond buttons, for example through line-height or `font: inherit`. Those deltas are fixed, not re-pinned.
- `app-card` inside a `<button>` follows the board's precedent, but strict HTML validators flag it.
- The `RULES` mirror for the lobby subtitle can drift from `MatchRules`. A comment names the source, and `/api/rules` is the authority elsewhere.

## Success Criteria (Summary)

- A player goes from sign-in through the lobby to new-match, rules and the board, and every screen looks like part of the same game.
- Every screen's loading, empty, error, disabled and focus states are visible in screenshots or marked N/A with a reason.
- No component CSS on these screens holds a literal colour or size. The next agent is pointed to the tokens and `ui/` by `AGENTS.md`.
