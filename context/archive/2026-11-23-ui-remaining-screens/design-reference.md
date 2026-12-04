# Design reference — raw values (screens)

Source: Claude Design canvas "ITCardBrawl — Card frame, Battle board, Main menu"
(https://claude.ai/artifact/UDTNmTGxfcCzaZ4v1yyd5t, canvas version `1795462416-08a6`, read 2026-12-03),
artboards `project/Login.dc.html` (L:), `project/Main.dc.html` (M:), `project/FactionSelect.dc.html`
(F:) and `project/Rules.dc.html` (R:). The `*En` twins carry the same values with English copy. Values
are copied verbatim; the token is the role name it has in `frontend/src/styles.css`. Values the board
already had (prod-ui, `context/archive/2026-11-22-prod-ui/design-reference.md`) are listed only where a
screen uses them in a new role.

## Colours

| Token | Value | Role in the design | Source |
| --- | --- | --- | --- |
| `--color-ground` | `#12151B` | screen ground (sign-in main column, lobby, faction select, rules) | L:40; M:18; F:18; R:18 |
| `--color-scrim` | `rgba(11,13,17,0.45)` | darkens the faction backgrounds behind the lobby | M:21 |
| `--color-panel-glass` | `rgba(18,22,28,0.92)` | lobby menu panel, rules panels | M:45; R:28, 42, 59 |
| `--color-tile-ground` | `#0E1116` | faction tile ground under the art; sign-in left half ground | F:33; L:18 |
| `--color-tile-shade-top` / `-bottom` | `rgba(14,17,22,0.55)` → `rgba(14,17,22,0.9)` | gradient over the faction art in a tile | F:36 |
| `--color-chip` | `rgba(14,17,22,0.8)` | keyword chip ground (border `--color-border-strong`) | F:44 |
| `--color-accent-developers` | `#4C9AFF` | brand-mark glyph, "Developerzy" pill, info notice line (same value as the developers `--faction-accent`) | L:34, 50, 88; M:27 |
| `--color-accent-testers` | `#FF9F43` | "Brawl" in the wordmark, "Testerzy" pill, warning notice line, lobby primary (same value as the testers `--faction-accent`) | L:36, 51, 87; M:28, 52 |
| `--color-provider-github` / `--color-on-provider-github` | `#F0F3F6` / `#1F2328` | GitHub sign-in button and its icon/text | L:67-68 |
| `--color-notice-danger` (line `--color-danger`) | `rgba(229,72,77,0.12)` / `#E5484D` | loginFailed notice | L:86 |
| `--color-notice-warning` (line `--color-accent-testers`) | `rgba(255,159,67,0.12)` / `#FF9F43` | serverUnavailable notice | L:87 |
| `--color-notice-info` (line `--color-accent-developers`) | `rgba(76,154,255,0.12)` / `#4C9AFF` | loggedOut notice | L:88 |
| `--color-hp-text` | `#FF8A8E` | "HP" in the rules card legend (text on a panel; the badge stays `--color-danger`) | R:50 |

Existing tokens in screen roles: pressed language segment and borders `--color-border` `#2A313C`
(L:42-43; M:31-32); Google button and secondary nav `--color-raised` + `--color-border-strong`
(L:71; M:56); brand tile `--color-raised-2` (L:50; M:27); links `--color-link` / `--color-link-hover`
(L:15); muted labels `--color-text-muted` `#9BA7B4`, lead text `--color-text-secondary` `#C9D1D9`;
rules "Atak" `--color-attack` `#FFD166` (R:50).

## Radii

| Token | Value | Role | Source |
| --- | --- | --- | --- |
| `--radius-control` | 10px | language switch group, logout, "Menu" / "Wróć do menu" links | L:42; M:31, 40; F:23; R:23 |
| `--radius-control-md` | 12px | sign-in buttons (56 tall), md brand tile, "Zagraj" pill | L:67, 71; M:27; F:39 |
| `--radius-control-lg` | 14px | lobby nav buttons, lg brand tile | M:52, 56; L:50 |
| `--radius-notice` | 12px | notice box | L:60 |
| `--radius-chip` | 15px | 30-tall pills and keyword chips | L:34, 36; F:44 |
| `--radius-panel` | 20px | faction tile | F:33 |
| `--radius-user-chip` | 22px | lobby user chip (44 tall) | M:35 |
| `--radius-menu` | 24px | lobby menu panel | M:45 |

Rules panels use the existing `--radius-zone` 16px (R:28).

## Shadows

| Token | Value | Role | Source |
| --- | --- | --- | --- |
| `--shadow-panel` | `0 30px 80px rgba(0,0,0,0.5)` | lobby menu panel | M:45 |
| `--shadow-tile` | `0 16px 40px rgba(0,0,0,0.4)` | faction tile | F:33 |

## Type

| Token | Value | Use | Source |
| --- | --- | --- | --- |
| `--text-xs` | 13px | pills (700, uppercase, 0.06em), avatar initial, provider label, eyebrow (600, 0.1em), keyword chips | L:34; M:36, 38; F:26, 44 |
| `--text-sm` | 14px | language segment (600), "vs", footnote, deck line, rules notes and legend | L:35, 43, 77; F:46; R:39, 46 |
| `--text-md` | 15px | notice, user name (500), logout (500), back links (600), rules body | L:60; M:37, 40; F:23; R:30, 32, 61 |
| `--text-md-plus` | 16px | welcome line, faction footer hint | M:47; F:59 |
| `--text-lg` | 17px | sign-in buttons (600), lobby subtitle, tile description | L:67, 71; M:49; F:42 |
| `--text-lg-plus` | 18px | sign-in lead, secondary nav (600), md brand glyph, "Zagraj" pill (display 700) | L:56; M:27, 56; F:39 |
| `--text-xl` | 20px | lg brand glyph; notice icon box | L:50, 61 |
| `--text-xl-plus` | 22px | rules panel `h2` (display) | R:29 |
| `--text-2xl` | 24px | lobby primary nav (display 700) | M:52 |
| `--text-2xl-plus` | 28px | md wordmark (display 700) | M:28 |
| `--text-display-sm` | 34px | lg wordmark; faction select `h1` | L:51; F:27 |
| `--text-display` | 40px | faction name in a tile; rules `h1` | F:38; R:22 |
| `--text-display-plus` | 44px | sign-in `h1` (line-height 1.08) | L:55 |
| `--text-display-lg` | 48px | lobby `h1` (line-height 1.05) | M:48 |

Letter spacing: `--tracking-tight` -0.02em (L:55; M:48), `--tracking-snug` -0.01em (L:51; M:28;
F:27, 38; R:22), `--tracking-wide` 0.06em (L:34), `--tracking-wider` 0.1em (F:26). Line heights
(1.05–1.5) stay unitless in the screen CSS.

## Sizes and borders

| Token | Value | Use | Source |
| --- | --- | --- | --- |
| `--control-sm` | 44px | language segment, user chip, logout, back links, "Zagraj" pill | L:43; M:32, 35, 40; F:23, 39; R:23 |
| `--control-md` | 56px | sign-in buttons, secondary nav; screen header height | L:67, 71; M:25, 56; F:22; R:21 |
| `--control-lg` | 68px | lobby primary nav | M:52 |
| `--control-min-width` | 48px | language segment min width | L:43; M:32 |
| `--chip-height` | 30px | pills, keyword chips | L:34; F:44 |
| `--avatar-sm` | 32px | user chip avatar / initial | M:36 |
| `--brand-mark-md` / `--brand-mark-lg` | 48px / 56px | brand tile | M:27; L:50 |
| `--border-thin` | 1px | every hairline border | throughout |
| `--border-divider` | 2px | sign-in faction divider | L:23 |
| `--border-accent` | 3px | faction tile border in the accent | F:33 |

## Spacing

New steps after `--space-6` (20px): `--space-7` 24px (F:20, 22; R:20, 26, 28), `--space-8` 28px
(F:36; M:45 gap), `--space-9` 32px (L:40; M:23; F:20, 31), `--space-10` 36px (L:48), `--space-11` 48px
(M:45 padding), `--space-12` 56px (M:23; F:20; R:20), `--space-13` 64px (L:40; F:58 footer height).

Values between steps, left to the screen phases to map onto the nearest step or a new token: 10px gaps
(L:33; M:35, 46; R:32), 18px pill/back-link padding (F:39; R:23), 22px / 20px list indent (R:32,
46), 2px `dd` margin (R:62-66), 400px / 720px / 800px / 460px / 560px layout widths (L:20-22, 48; M:19-20,
45).

## Sign-in left half (decoration)

`BgDevelopers` | 2px `--color-border` divider | `BgTesters`, 800px wide (L:20-23). The three rotated
cards (L:24-32) are out of scope (plan *What We're NOT Doing*). Pills: "Developerzy" / "vs" /
"Testerzy", 30 tall, accent ground, `--color-on-accent` text (L:33-37).
