# DESIGN.md — Board Green

The visual system for Chess Stats. Mode: **Operate**. People use it to study their own games, so the screens must be easy to scan, behave the same way everywhere, and stay calm. Brand shows in small details: the board-green accent, the checker logo, and one filled hero card per screen.

Approved reference mock: `.impeccable/mocks/v2/board.tpl.html` (light and dark builds sit next to it).

## Shell
- **Floating sidebar** (`.sidebar`, 236 px): a sticky card with a gap around it. It holds the brand (3×3 checker `.logo`), the main nav (Overview, Games, Openings, To review), the **Data** group (Import, Settings), and a green **Private by design** card at the bottom that links to the backup section.
  - Nav items have a 32 px icon `.tile`. The active item's tile fills with the accent colour. Counts go in `.n`. The unreviewed-loss count is a red `.badge`.
  - At ≤960 px the sidebar becomes an off-canvas drawer. `.menubtn` opens it and `.scrim` closes it.
- **Top bar** (`.topbar`): breadcrumb, global search (`Ctrl K`, matches opponents and openings), theme toggle, and the primary **Import games** button.
- **Page head** (`.pagehead`): an h1 plus a muted `.sub` line, with `.actions` on the right.

## Colour
Tokens live in `src/styles.css`. Light values are on `:root` and dark values on `:root[data-theme='dark']`.

| Role | Light | Dark |
|---|---|---|
| Page `--bg` | #F4F6F4 | #090D0C |
| Card `--panel` | #FFFFFF | #111816 |
| Text `--fg` / `--muted` | #111816 / #66726C | near-white / grey-green |
| Accent `--accent` | #127A55 | #38C98F (with dark text `--onaccent`) |
| Hero card `--hero` | #0F5C42 | #0E3B2C |
| Win / loss / draw | `--ok` / `--bad` / `--draw` | brighter versions in dark |

- There is one filled green hero per screen at most (the rating card on Overview). Everything else is a white or near-black card on a tinted page.
- Win, loss and draw colours are used only for results data, never for decoration.
- Board squares are #EBEFE7 and #7C9F8A. They are the same in both themes and match the `.mini` board.
- Theme: `src/theme.ts` handles system, light and dark, stored in `localStorage['chess-stats:theme']`. An inline script in `index.html` sets `data-theme` before first paint so the page never flashes the wrong theme.

## Type
- **Onest Variable**, self-hosted through `@fontsource-variable/onest`. Never load fonts from Google: the app makes no network calls it does not need.
- Sizes:
  - Page h1: 26 px / 700.
  - Card h2: 15 px / 600.
  - Body text: 14 px.
  - Table headers: 11.5 px, uppercase, muted.
  - KPI values: 24 px / 700 with tabular numbers.
  - Hero rating: 52 px.

## Components
- **Cards:** `.card` has a 16 px radius, a soft shadow and a 1 px line border. `.card.flush` is for cards whose table runs edge to edge; give it a `.cardhead` (title, subtitle and an action link). Never nest one card inside another; use a `--soft` tinted block instead.
- **Filters:** `.chips` are pill buttons and pill-shaped `select.chip`s. `.on` marks the active one. `.count` on the right says how many games are in view.
- **Segmented control:** `.seg` with `button.on`. Use it for two to four mutually exclusive views.
- **Tables:**
  - Cells are numeric and right-aligned by default; use `.left` for text cells.
  - Result is shown as `.pill.win/.loss/.draw` and side as a `.side` swatch.
  - Openings get an `.eco` badge. Win rate is shown as `.prog` or `.wdlbar`.
- **Buttons:** `button.primary` / `.btnlink.primary` for the single main action, plain `button` for secondary actions, `button.danger` for destructive ones.
- **Icons:** `src/ui/Icon.tsx`, line icons at stroke 1.75 in `currentColor`. Don't use emoji or Unicode glyphs for controls.
- **KPI tiles:** `.kpi` is an icon tile, a label, a value and an `em` subline.

## Charts
- Charts are hand-rolled d3 in `src/charts/`. They read CSS variables only, so they follow the theme.
- Grid lines are dashed, at 22% of `--muted`. There is no left axis domain line.
- `RatingChart` has a `hero` variant that draws in white on the green hero card. It uses a gradient area and a marked last point. With ratings from several sites it takes `lines` (one per site: Chess.com white, Lichess `--plat-lichess` amber, PGN `--plat-other` sky) and drops the area fill; the rating card then lists a block per site, which doubles as the legend.

## Motion
- Hover and press transitions only, 120–180 ms.
- The drawer slides in.
- `prefers-reduced-motion` turns all of this off.
