# DESIGN.md — Board Green

The visual system for Chess Stats. Mode: **Operate**. People use it to study their own games, so the screens must be easy to scan, behave the same way everywhere, and stay calm. Brand shows in small details: the board-green accent, the checker logo, and one filled hero card per screen.

## Shell
All of it is Tailwind utilities in `src/App.tsx`, `src/ui/Sidebar.tsx` and `src/ui/Search.tsx`.
- **Floating sidebar** (236 px): a sticky card with a gap around it. It holds the brand (3×3 checker logo), global search (`Ctrl K`, matches opponents, openings, courses, puzzle themes and pages), the main nav (Overview, Games, Openings, Insights, To review), the **Train** (Puzzles, Opening trainer, Endgames, Analysis board) and **Data** groups, and at the bottom the import and bulk-review status, a small green **Private by design** card that links to the backup section, and a row with the theme toggle, sync status and version.
  - **Sub-pages** sit under their section while you are in it (Insights, Puzzles): indented along a hairline, in named groups for Puzzles, the current one tinted in the accent. There are no tab rows in page headers.
  - Nav items have a `Tile`. The active item's tile fills with the accent colour. Counts are muted; the unreviewed-loss count is a red pill.
  - At ≤960 px the sidebar becomes an off-canvas drawer: the menu button (`aria-expanded`) opens it, and the scrim, Escape or any link in it closes it.
- **No top bar on desktop.** Content starts at the first row of the page. At ≤960 px a slim bar holds the menu button, page title, status indicators and a search button.
- **Page head**: `PageHeader`, one row per page: the h1, then the page's filters, then a count or action on the right. The page name appears once. No sentence that only describes the page.

## Colour
Tokens live in `src/styles.css`. Light values are on `:root` and dark values on `:root[data-theme='dark']`.

| Role | Light | Dark |
|---|---|---|
| Page `--bg` | #F4F6F4 | #090D0C |
| Card `--panel` | #FFFFFF | #111816 |
| Text `--fg` / `--muted` | #111816 / #66726C | #E8EFEB / #8A988F |
| Lines `--line` | #E3E7E4 | #1F2A26 |
| Field outline `--field` (text areas, checkboxes; inputs and selects use `--line`) | #7F8B85 | #5F6E67 |
| Accent `--accent` | #127A55 | #38C98F (with dark text `--onaccent`) |
| Hero card `--hero` | #0F5C42 | #0E3B2C |
| Win / loss / draw | `--ok` / `--bad` / `--draw` | brighter versions in dark |
| The same as text | `--ok-text` / `--bad-text` / `--warn-text` | darker in light, for 4.5:1 contrast |

- There is one filled green hero per screen at most (the rating card on Overview). Everything else is a white or near-black card on a tinted page.
- Win, loss and draw colours are used only for results data, never for decoration.
- Board squares are green (#EEEED2 and #769656, Chess.com's) unless Settings says brown, blue or grey. They are the same in both themes and on every board, `.mini` included.
- Arrows, marked squares, drawings and move badges have a second, colour-blind safe palette: good is blue, bad runs from yellow to dark red. Badges always carry a sign too.
- Theme: `src/theme.ts` handles system, light and dark, stored in `localStorage['chess-stats:theme']`; a change applies in every open tab. An inline script in `index.html` sets `data-theme` before first paint so the page never flashes the wrong theme.

## Type
- **Onest Variable**, self-hosted through `@fontsource-variable/onest`. Never load fonts from Google: the app makes no network calls it does not need.
- Sizes:
  - Page h1: 24 px / 700 (21 px on phones).
  - Card h2: 16 px / 600.
  - Body text: 14 px. Text fields: 16 px on phones, so iPhones don't zoom in.
  - Table headers: 11.5 px, uppercase, muted.
  - KPI values: 24 px / 700 with tabular numbers.
  - Hero rating: 48 px (36 px on phones, or with several sites).
- Set sizes in `rem`, so pages follow the browser's text size, and let rows wrap: nothing may be cut off at 200%.

## Components
The UI is Tailwind CSS v4 with shadcn/ui components in `src/components/ui/`. Palette variables stay in `src/styles.css`
and `src/index.css` maps them to shadcn token names (`bg-card`, `text-muted-foreground`, `border-border`, `text-ok`,
`bg-hero`, ...). Use the Tailwind spacing and type scale and the semantic tokens; no hex colours or arbitrary sizes.
Type sizes follow Tailwind (`text-xs` 12, `text-sm` 14, `text-base` 16, `text-lg` 18, ...): body and explanatory text
is `text-sm`, short meta lines are `text-xs`. See CLAUDE.md "Styling" for the layer order and conventions.
- **Cards:** `Card` has a 16 px radius, a soft shadow and a 1 px line border. `<Card flush>` is for cards whose table runs edge to edge; give it a `CardHeader` (title, subtitle and an action link). Never nest one card inside another; use a `bg-accent` tinted block instead. Page tops use `PageHeader`, empty states `EmptyState`.
- **Filters:** one **Filters** button in the `PageHeader` row (`ui/FiltersPopover.tsx`): the fields are labelled `Select`s in a popover, the number in use is its badge, and each one in use shows beside it as a removable chip. Searches, tabs and sorting stay in view. The count sits at the right end.
- **Segmented control:** `ButtonGroup` + `ButtonGroupItem`. Use it for mutually exclusive choices; it wraps when it runs out of room. `Tabs` for panel switching.
- **Tables:**
  - Plain `table` markup styled by `styles.css`; the phone card layout (`table.cards`, `c-*` cells) is a custom pattern.
  - Cells are numeric and right-aligned by default; use `.left` for text cells.
  - Result is shown as `Badge variant="win|loss|draw"` and side as a `.side` swatch.
  - Openings get an `.eco` badge. A score or win/draw/loss split is shown as `.prog`, `.wdlbar` or `ScoreBars`.
- **Buttons:** `Button` (default variant) for the single main action, `variant="outline"` for secondary actions, `variant="danger"` for destructive ones, `variant="link"` for inline links; `asChild` around a `Link` for navigation buttons.
- **Focus:** a solid 2 px ring in the accent colour on every control. A state is never shown by colour alone (retry dots carry a check or a cross).
- **Touch:** at least 44 px on phones for small controls, with an invisible hit area where the control looks smaller.
- **No value:** an en dash (–).
- **Forms:** `Input`, `Textarea`, `Select`, `Checkbox`. Overlays: `Dialog`, `Popover`.
- **Icons:** `lucide-react`, mapped by name in `src/ui/Icon.tsx`. Don't use emoji or Unicode glyphs for controls.
- **KPI tiles:** a `Card` with a `Tile`, a label, a value and a muted subline (see the Overview and Puzzle dashboard).

## Game review
- Two steps: the numbers once (summary), then the moves. Numbers never sit next to the analysis.
- The board leads: it takes all the height the window has, and everything else fits around it without page scroll.
- One panel beside the board, split by lines, not a stack of cards. Retry and key moments appear at its top only when
  their button under the board is on.
- The engine's better line is a `bg-muted` block under the move it corrects.

## Charts
- Charts are hand-rolled d3 in `src/charts/`. They read CSS variables only, so they follow the theme.
- Grid lines are dashed, at 22% of `--muted`. There is no left axis domain line.
- `RatingChart` has a `hero` variant that draws in white on the green hero card. It uses a gradient area and a marked last point. The daily line is thin under a bold smoothed one once there are 12 rated days. With ratings from several sites or accounts it takes `lines` (one each, a site's second account dashed: Chess.com white, Lichess `--plat-lichess` amber, PGN `--plat-other` sky) and drops the area fill; the rating card then lists a block per site, which doubles as the legend.

## Motion
- Hover and press transitions, 120–180 ms.
- Loading is the only looping motion: `Skeleton` pulse, `Spinner` in a busy button, and the puzzle board's 3×3 diagonal wave (`board-wave`). A loading board has no pieces and is dimmed, so it never looks playable.
- The drawer slides in.
- `prefers-reduced-motion` turns all of this off, dialogs and menus included (looping animations use `motion-safe:`).
