---
name: Chess Stats · Board Green
description: A quiet table for studying your own games.
colors:
  board-green: "#127a55"
  board-green-hover: "#0f6948"
  on-green: "#ffffff"
  green-wash: "#e6f3ed"
  deep-felt: "#0f5c42"
  page: "#f4f6f4"
  panel: "#ffffff"
  sunken: "#f2f4f2"
  line: "#e3e7e4"
  field: "#7f8b85"
  ink: "#111816"
  ink-soft: "#36413c"
  ink-muted: "#66726c"
  win: "#16a34a"
  loss: "#d2453a"
  warn: "#c27a12"
  draw: "#a7b0ab"
  win-text: "#117336"
  loss-text: "#ad2f26"
  warn-text: "#8a5508"
  square-light: "#eeeed2"
  square-dark: "#769656"
  lichess-amber: "#f4c869"
  pgn-sky: "#9ed3f5"
  board-green-dark: "#38c98f"
  board-green-hover-dark: "#4fd8a0"
  on-green-dark: "#06231a"
  deep-felt-dark: "#0e3b2c"
  page-dark: "#090d0c"
  panel-dark: "#111816"
  sunken-dark: "#18211e"
  line-dark: "#1f2a26"
  field-dark: "#5f6e67"
  ink-dark: "#e8efeb"
  ink-soft-dark: "#c1ccc6"
  ink-muted-dark: "#8a988f"
  win-dark: "#3dd68c"
  loss-dark: "#ff6b5f"
  warn-dark: "#f0a63a"
  draw-dark: "#56635c"
typography:
  display:
    fontFamily: "'Onest Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1
  headline:
    fontFamily: "'Onest Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "'Onest Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    letterSpacing: "-0.01em"
  body:
    fontFamily: "'Onest Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "'Onest Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
  table-header:
    fontFamily: "'Onest Variable', system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "0.71875rem"
    fontWeight: 600
    letterSpacing: "0.04em"
  mono:
    fontFamily: "ui-monospace, 'Cascadia Code', Menlo, monospace"
    fontSize: "0.8125rem"
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  card: "16px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  row: "10px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.board-green}"
    textColor: "{colors.on-green}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.board-green-hover}"
  button-outline:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "36px"
  button-outline-hover:
    backgroundColor: "{colors.sunken}"
  button-danger:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.loss-text}"
    rounded: "{rounded.lg}"
    height: "36px"
  input:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "4px 12px"
    height: "36px"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "18px 20px"
  card-hero:
    backgroundColor: "{colors.deep-felt}"
    textColor: "{colors.on-green}"
    rounded: "{rounded.card}"
    padding: "22px 24px 14px"
  chip:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    padding: "0 13px"
    height: "32px"
  chip-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
  segment-active:
    backgroundColor: "{colors.green-wash}"
    textColor: "{colors.board-green}"
  badge-tag:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "1px 8px"
  tile:
    backgroundColor: "{colors.green-wash}"
    textColor: "{colors.board-green}"
    rounded: "{rounded.xl}"
    size: "40px"
---

# Design System: Chess Stats · Board Green

## Overview

**Creative North Star: "The Study Table"**

Chess Stats is a quiet table where a player goes through their own games. The board leads, the numbers are laid out where they can be read at a glance, and everything else stays out of the way. The mode is **Operate**: screens are easy to scan and behave the same way everywhere.

The feel is calm and precise. Soft cards sit on a faintly green-grey page, one board-green accent marks what you can act on or where you are, and at most one surface per screen is filled deep green. Brand shows in small things: the accent, the 3×3 checker logo and that one hero card. Light and dark are equals.

**Key Characteristics:**
- One accent, one filled green moment per screen.
- Flat, readable surfaces with a soft shadow; nothing decorative.
- Numbers in tabular figures.
- The board takes the room; controls fit around it.

## Colors

A green-tinted neutral ground, one board green, and result colours that carry data.

### Primary
- **Board Green** (`board-green`): primary buttons, links, focus ring, the active nav tile and the current choice.
- **Green Wash** (`green-wash`, shadcn `accent`): tinted blocks, the selected table row, the active segment and soft tiles. In dark it is the dark accent at 13% opacity.
- **Deep Felt** (`deep-felt`): the filled hero card and the sidebar's privacy card.

### Tertiary
- **Lichess Amber** (`lichess-amber`) and **PGN Sky** (`pgn-sky`): extra rating lines on the hero card, beside white for Chess.com.

### Neutral
- **Page** (`page`), **Panel** (`panel`), **Sunken** (`sunken`): the ground, cards and controls, and hover fills or tracks.
- **Ink** (`ink`), **Soft Ink** (`ink-soft`), **Muted Ink** (`ink-muted`): text, form labels, and meta lines.
- **Line** (`line`): card, divider, input and select borders. **Field** (`field`) is the 3:1 outline for text areas and checkboxes.

### Results
- **Win**, **Loss**, **Draw**, **Warn** fill bars, badges and marks. As text in light mode they use `win-text`, `loss-text` and `warn-text`, which reach 4.5:1.

### Boards and analysis
- Squares are green (`square-light`, `square-dark`) unless Settings says brown, blue or grey. They are the same in both themes and on every board.
- Arrows, marked squares, drawings and move badges have their own tokens in `src/styles.css`, with a second colour-blind safe palette (`data-palette="safe"`).

Values are CSS variables in `src/styles.css` (`:root` and `:root[data-theme='dark']`), mapped to shadcn names in `src/index.css`. The frontmatter's `-dark` entries are the dark theme.

### Named Rules

**The One Green Moment Rule.** A screen has at most one filled deep-green surface in its content.

**The Never Colour Alone Rule.** A state or a verdict also has a sign, an icon or a word.

## Typography

**Body Font:** Onest Variable (with system-ui, Segoe UI), self-hosted through `@fontsource-variable/onest`.
**Mono Font:** ui-monospace (with Cascadia Code, Menlo), for move lines, FEN and PGN fields and key caps.

One friendly sans does everything; weight and size carry the hierarchy. The whole page uses tabular figures.

### Hierarchy
- **Display** (700, 3rem): the hero rating; smaller on phones.
- **Headline** (700, 1.5rem, 1.2): the page h1; 1.3125rem on phones. KPI values share this size.
- **Title** (600, 1rem): card headings.
- **Body** (400, 0.875rem, 1.5): text and explanatory sentences.
- **Label** (500, 0.75rem): meta lines, chips, badges, KPI labels.
- **Table header** (600, 0.71875rem, 0.04em, uppercase, muted).

### Named Rules

**The Rem Rule.** Sizes are in `rem` and rows wrap, so nothing is cut off at 200% browser text. Only text drawn inside SVG boards and charts is fixed.

**The No Zoom Rule.** Text fields are 1rem below 640px, so iPhones don't zoom in on focus.

## Layout

**Shell** (`src/App.tsx`, `src/ui/Sidebar.tsx`, `src/ui/Search.tsx`): a centred grid up to 1680px with a floating, sticky sidebar card (14.75rem) and a 24px gap.
- The sidebar holds the brand, global search (`Ctrl K`), the main nav, the Train and Data groups, then import and review status, the privacy card, and a row with theme toggle, sync status and version.
- Sub-pages unfold under their section, indented along a hairline. Pages have no tab row of their own.
- At 960px and below the sidebar is a drawer and a slim bar holds the menu button, title, status indicators and search. There is no top bar on desktop.

**Page head:** `PageHeader` is one row: the h1, the page's controls, a short note, and an action or count on the right. No sentence that only describes the page. The h1 is screen-reader-only at 960px and below.

**Grids and rhythm:** cards stack with 16px between them; KPI rows are four across, then two, with 20px gaps. Controls in a row are 10px apart.

**Breakpoints:** 960px (drawer), 1180px (two-column grids stack), 640px (phone: tables become cards). Board pages add their own `review-*` and `puzzle-*` variants so the board never shrinks to make room for a panel.

**Game review:** summary first, then moves. The board takes the height the window has, with one panel beside it, split by lines rather than stacked cards.

## Elevation & Depth

Depth is soft and shallow: tonal layering of page, panel and sunken, a 1px line, and one diffuse shadow on cards.

### Shadow Vocabulary
- **card** (`0 1px 2px rgba(17,24,22,.04), 0 6px 20px rgba(17,24,22,.05)`): cards, dialogs, the sidebar.
- **pop** (`0 4px 12px rgba(17,24,22,.08), 0 16px 40px rgba(17,24,22,.12)`): chart tooltips and the floating bulk-action bar.

Dark mode uses stronger black shadows from the same two variables. Dialogs sit on a 45% black scrim, the menu drawer on 35%.

## Shapes

Gently rounded, growing with the surface: controls 10px, tiles 12px, cards and dialogs 16px. Chips, badges, progress tracks and the bulk bar are full pills. Tables have horizontal lines only. Boards in miniature are clipped at 8px.

## Components

shadcn/ui in `src/components/ui/`, icons from `lucide-react` mapped by name in `src/ui/Icon.tsx`.

### Buttons
Quiet and compact: 36px high, 10px corners, 0.875rem medium.
- **Primary** (`default`): filled Board Green, semibold, for the single main action.
- **Outline**: panel with a line border; hover fills Sunken. **Danger** is the same with loss-coloured text. **Ghost** and **link** carry the rest.
- **Focus:** a 2px ring in the accent. **Disabled:** 50% opacity.

### Segmented control, tabs and chips
- **ButtonGroup**: joined buttons for one choice of several; the current one has a Green Wash fill and accent text.
- **Tabs**: a pill strip on a sunken track; the active tab is a raised panel.
- **Chip**: independent toggles; on is filled Ink.

### Cards
Panel, line border, 16px corners, soft shadow, 18px by 20px padding (16px on phones). `flush` removes the padding so a table runs edge to edge under a `CardHeader`. **EmptyState** is a centred heading, muted line and actions.

**KPI card:** soft tile with an icon, muted label, large value, muted subline and an optional change from the period before, coloured only when it is more than luck.

**Hero card:** Deep Felt with white text and hairlines in translucent white, holding the rating and its chart.

### Filters
One **Filters** button in the page head (`src/ui/FiltersPopover.tsx`) opens labelled `Select`s in a popover; each filter in use shows as a removable chip. Searches, tabs and sorting stay in view.

### Inputs
36px, line border, 10px corners; focus turns the border accent with a 1px ring. Invalid fields turn loss red.

### Tables
Right-aligned numbers, left first column, uppercase muted headers, hover and selected rows tinted. Below 640px wide tables become cards. Results are `Badge` `win`, `loss` or `draw`; a missing value is an en dash.

### Navigation
Each item has a tile; the current one fills with the accent. Counts are muted, the unreviewed-loss count is a red pill.

### Charts
Hand-rolled d3 in `src/charts/`, reading CSS variables only. Dashed grid lines at 3 4, no left axis line, muted 0.75rem labels. On the hero card the lines are drawn in white, amber and sky.

### Motion
Short colour and border transitions (about 150ms). The only loops are loading ones: the skeleton pulse, the spinner, the page progress bar and the puzzle board's diagonal wave. `prefers-reduced-motion` stops them all, overlays included.

## Do's and Don'ts

### Do:
- **Do** use the semantic tokens and the Tailwind type and spacing scale.
- **Do** use `text-ok`, `text-destructive` and `text-warn` for result text, so light mode gets the darker shades.
- **Do** give small controls a hit area larger than they look on phones.
- **Do** put a new filter in the Filters popover, not in the header row.
- **Do** test at 375px, 768px and 1280px and above, in both themes.

### Don't:
- **Don't** write hex colours in components; board and analysis colours are tokens too.
- **Don't** add a second filled green surface to a screen's content.
- **Don't** load fonts or anything else from a third party.
- **Don't** use emoji or Unicode glyphs as controls.
- **Don't** add global classes to `src/styles.css`; it is being moved to utilities.
