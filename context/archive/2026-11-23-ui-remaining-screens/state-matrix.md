# State matrix: ui-remaining-screens

The 10x-ui definition of done for the four screens. Each cell names its screenshot in
`frontend/e2e/__screenshots__/screens.spec.ts/` (pinned at both `chromium-1440x900` and
`chromium-1280x720`, Linux), or says why the state does not apply. Screenshot names are shown without
the `-chromium-<viewport>-linux.png` suffix.

| Screen | Default | Loading | Empty | Error | Disabled | Hover | Focus-visible |
|---|---|---|---|---|---|---|---|
| `/sign-in` | `sign-in`; notices: `sign-in-login-failed` (danger alert), `sign-in-server-unavailable` (warning alert), `sign-in-logged-out` (info status) | N/A: the page sends no request, and the notice comes from the query string | N/A: no data list | `sign-in-login-failed`, `sign-in-server-unavailable` | N/A: the two OAuth controls are links and are never disabled | N/A here: shared `.btn` / `.btn-secondary` hover from `styles.css`, pinned on `new-match-tile-hover` and the board's buttons | N/A here: the global ring from `styles.css`, pinned on `new-match-tile-focus` |
| `/` (lobby) | `lobby` (avatar), `lobby-no-avatar` (name initial) | N/A: `authGuard` resolves `/api/me` before the route activates, and the subtitle numbers come from the frontend `RULES` mirror | N/A: no data list | `lobby-logout-error` (danger alert) | Not a screenshot: logout is disabled only while its POST is in flight. Covered by `lobby.spec.ts` "disables the logout button while the request is in flight", which uses the shared `.btn:disabled` look | N/A here: shared `.btn*` hover, see sign-in | N/A here: global ring, see sign-in |
| `/new-match` | `new-match` (two tiles with showcase art) | `new-match-loading` (a `role="status"` line, never-answering route) | `new-match-empty` (empty text, no grid) | `new-match-load-error` (danger alert, no grid); a start failure uses the same notice (`new-match.spec.ts`) | `new-match-starting` (every tile disabled, the clicked tile labelled) | `new-match-tile-hover` | `new-match-tile-focus` |
| `/rules` | `rules` (panels, example card, keywords) | `rules-loading` | N/A: keywords cover every `AbilityKeyword` value and the example card is required by the catalog, so a loaded response is never empty | `rules-load-error` (danger alert) | N/A: the only control is the "Wróć do menu" link | N/A here: shared `.btn` hover, see sign-in | N/A here: global ring, see sign-in |

## Not covered

- **Mobile viewport:** N/A. v1 is desktop only (`context/foundation/prd.md:139`, "Brak wersji
  mobilnej").
- **`/play-friend`, `/join/:code`:** outside this matrix. They were reworked into faction-tile
  screens on the shared `.faction-screen` layout (beyond Phase 4's header-only contract, accepted
  during implementation). Their states are covered by `pvp.spec.ts` and their unit specs.
- **Board (`/match`):** pinned by `match-board.spec.ts` (re-pinned in Phase 3).
