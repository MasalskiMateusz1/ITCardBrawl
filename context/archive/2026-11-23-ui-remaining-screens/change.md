---
change_id: ui-remaining-screens
title: Apply the prod-ui design system to sign-in, lobby and new-match
status: archived
created: 2026-11-23
updated: 2026-12-04
archived_at: 2026-12-04T09:04:39Z
---

## Notes

but use the same sources as in @context/archive/2026-11-22-prod-ui/plan.md

### Scope (from /10x-ui pre-audit)

- **Views:** `/sign-in`, `/` (lobby), `/new-match`, plus the app shell (`app.html` header, `i18n/language-switch`).
- **Contract variant:** existing design system. Extend the token layer in `frontend/src/styles.css` and
  the shared `ui/card` component from prod-ui. No second palette, no new component library.
- **Sources (same as prod-ui):** design canvas https://claude.ai/artifact/UDTNmTGxfcCzaZ4v1yyd5t
  (`Board.dc.html`, `Card.dc.html`, `Bg*.dc.html`), design values
  `context/archive/2026-11-22-prod-ui/design-reference.md`, research
  `context/archive/2026-11-22-prod-ui/research.md`. prod-ui deferred these screens explicitly
  (`context/archive/2026-11-22-prod-ui/plan.md:76-77`: "follow-up changes inherit the tokens").
- **Override (10x-ui one-view rule):** all three screens in one change instead of one per change.
  Accepted because each screen is 6–28 lines of markup and they share the shell.
- **Pre-audit counts:** 0 `var(--…)` refs and 0 `ui/` imports in lobby, sign-in, new-match and app shell;
  8 literal spacing/size values across their CSS.
