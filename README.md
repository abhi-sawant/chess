# Chess Stats

A private home for all your chess games. Import games from Chess.com, Lichess or any PGN, then:
- see where you win and lose,
- review games with Stockfish 19,
- train on 5.6 million lichess puzzles.

Everything runs and is stored in your browser. No account is needed and there are no analytics. If you want a backup
that survives clearing site data, an optional account syncs your library between browsers.

- **Local-first.** Games, reviews and puzzle progress live in IndexedDB. Stockfish runs as WebAssembly in a Web Worker.
- **Across sites.** Chess.com, Lichess and any PGN go into one library. A fingerprint of players, start time and
  moves removes duplicates.
- **Free deep review.** Chess.com-style move classifications, accuracy, eval graph, best lines, a coach and "learn from
  your mistakes". No paywall and no daily limit.
- **Honest openings.** Openings are named from the actual positions, so transpositions are caught.

Built with React 19, Vite 8, TypeScript, Dexie, chess.js, d3 and stockfish.js 19.

---

## Contents

- [Quick start](#quick-start)
- [Features](#features)
  - [Importing games](#importing-games)
  - [Overview, Games and Openings](#overview-games-and-openings)
  - [Game review](#game-review)
  - [Bulk review](#bulk-review)
  - [Puzzles](#puzzles)
  - [Settings and backups](#settings-and-backups)
  - [Account and sync (optional)](#account-and-sync-optional)
- [Privacy and network use](#privacy-and-network-use)
- [Development](#development)
- [Project layout](#project-layout)
- [Deployment](#deployment)
- [Licensing and credits](#licensing-and-credits)

---

## Quick start

Requires Node.js. The puzzle build script needs a Node version with built-in zstd; the project is developed on Node 26.

```
npm install          # also copies the Stockfish builds into public/engines/
npm run dev          # http://localhost:5173
```

Then:

1. Open **Settings** and add your username(s) for each platform. Stats only count games where one of your usernames
   played.
2. Open **Import**. Either sync your Chess.com account or paste/drop PGN or Chess.com JSON.
3. Browse **Overview**, **Games** and **Openings**, and open any game's **Review**.
4. Optional: run `npm run puzzles` once to install the puzzle database. See [Puzzles](#puzzles).

---

## Features

### Importing games

The Import page has two ways in.

**Sync from Chess.com.** Enter a username. The app downloads every public game and your current ratings from the
Chess.com Published-Data API. Only the username is sent. Later syncs fetch only the months that can have new games. A
full resync is available too. Cancelling keeps the games already imported. Synced ratings appear on the Overview.

**Paste or drop a file.** One box auto-detects:
1. Single or multi-game **PGN** from any site.
2. One **Chess.com month**: `{"games":[...]}`, the shape the API returns for a monthly archive.
3. An **object of months keyed by archive URL**, a Chess.com bulk export such as `games-data.json`.

Import details:
- The import runs in a Web Worker, so large files don't freeze the page.
- **Duplicates** are skipped using a fingerprint of players, start time and moves. So the Chess.com API form and the
  bare PGN of the same game count as one game.
- **Openings** are detected from the moves by position (EPD lookup in the lichess CC0 opening set), not read from site
  metadata. The site's own label is kept only for comparison.
- **Recent imports** lists each import with counts of added, duplicate, failed and unmatched games.

### Overview, Games and Openings

**Overview** (the Dashboard):
- A hero rating card with the rating history per time control.
- Win/draw/loss summary and KPIs.
- Win rate by colour and opponent.
- How games end (checkmate, resignation, timeout, ...).
- Games per month.
- Top openings.
- Chess.com ratings from the last sync.
- A **To review** card.

You can filter by platform, time control, colour and date range.

**Games**:
- A searchable, filterable table, by opponent or opening, time control, result and review status.
- Select games to review them in bulk.
- **To review** in the sidebar is a shortcut to your unreviewed losses from the last 30 days. Its badge shows how many
  there are.

**Openings**: an opening tree of families and variations with your results in each.

**Search** (`Ctrl K` / `⌘ K`) in the top bar jumps to an opponent's games or to an opening.

### Game review

Open **Games → Review** on any game. Stockfish 19 analyses every position on your device.

**Engines** (pick one in the review or bulk-review dialog, depth 12–20):

| Engine | Size | Notes |
|---|---|---|
| Stockfish 19 Lite | 1.7 MB | Default. Single thread, loads instantly. |
| Stockfish 19 Lite (multi-thread) | 1.6 MB | Faster on multi-core CPUs. Needs a cross-origin isolated page (COOP/COEP headers). Falls back to Lite if threads can't start. |
| Stockfish 19 Full NNUE | ~94 MB | Strongest. Downloaded on demand and cached in the browser. |

**The review shows:**
- Per-move classification: brilliant, great, best, excellent, good, book, forced, inaccuracy, mistake, miss and blunder.
- Badges and best-move arrows on the board.
- Accuracy per side, ACPL, estimated game rating and per-phase accuracy (opening, middlegame, endgame).
- An eval graph and a move-time chart built from `%clk` comments.
- For every move that wasn't the engine's choice:
  - the best move and its full line, which is clickable, with hover previews and "Play line",
  - the engine's continuation after your move,
  - the top 3 alternatives.
- Rule-based coach explanations of what went wrong or right.
- **Learn from your mistakes**: replay your errors and try to find the better move.

**Interactive analysis board:**
- Drag or click moves to build variations. They show inline, like lichess.
- The evaluation bar follows you into variations (and works on unreviewed games): positions without a stored review eval are evaluated by Stockfish in the background, even with the Engine panel off.
- Right-click a move to comment on it, promote it or delete it.
- Draw arrows and circles with right-click. Shift, Alt and Shift+Alt change the colour.
- Live Stockfish with 1–5 lines and a threat mode.
- Your variations, comments and drawings are saved per game.
- Optional opening explorer with three sources: your own games, Masters and the Lichess database.
- Optional endgame tablebase for 7 pieces or fewer.
- **Share & export**: annotated PGN with classifications, evals, clocks and your variations.

**Keyboard shortcuts** (press `?` on the review page):

| Key | Action |
|---|---|
| `←` / `→` | Previous / next move |
| `Home` / `End` | Start / end of the line |
| `↑` / `↓` | Switch between variations |
| Mouse wheel on board | Step through moves |
| `Space` | Play the best engine move |
| `L` / `X` | Toggle live engine / show opponent threat |
| `F` / `A` | Flip board / autoplay |
| `R` | Learn from your mistakes |
| `N` / `P` | Next / previous key moment |
| `Esc` | Close help, leave retry mode |

Reviews are cached, so reopening a game is instant. Classification and accuracy are recomputed from the cached engine
output, so improvements to them apply to old reviews without re-analysis. When the stored analysis format changes,
older reviews are marked outdated rather than deleted.

### Bulk review

Select games on the Games page and choose **Review selected**. You can pick the engine and depth. The dialog estimates how long
the run will take.

Games are analysed in the background with a pool of engines (up to 4 Lite workers, depending on your CPU). The run
keeps going while you move around the app, and its progress shows in the top bar. Games that already have an
up-to-date review are skipped unless you ask to re-run them. The browser warns you before you close the tab
mid-run.

### Puzzles

A lichess-style trainer over the [lichess open puzzle database](https://database.lichess.org/#puzzles) (CC0, ~5.6M
puzzles), served as static files.

- **Rated training**, with a Glicko-2 puzzle rating and a difficulty setting.
- **Themes** in categories, with your success rate on each.
- **Puzzles by opening**.
- **Puzzle Storm**: 3 minutes.
- **Puzzle Streak**: one mistake ends it.
- **Puzzle Rush**: 3 min, 5 min or Survival, with three strikes.
- **Daily puzzle**.
- **From my games**: puzzles made from mistakes in your reviewed games.
- **Dashboard**: rating history, performance, strongest and weakest themes, and full history.

The puzzle database is not in the repo. Build it once:

```
npm run puzzles                    # downloads ~280 MB (cached in .cache/), writes public/puzzles/
npm run puzzles -- --limit 50000   # quick partial build for development
```

Without it, the puzzle pages show a "not installed" message. The rest of the app works normally. Shards are gzip TSV
files grouped by 50-point rating band. The browser fetches them on demand and caches them.

### Settings and backups

- **Your usernames** per platform (Chess.com, Lichess, other). Changing them re-matches every game to your side.
- **Appearance**: system, light or dark theme.
- **App**: install Chess Stats as an app, see offline status, and ask the browser to keep your data from being cleared
  when the device is low on space (see [Install and offline](#install-and-offline)).
- **Game review**:
  - move sounds,
  - best-move arrows,
  - classification badges,
  - the opt-in lichess opening explorer and tablebase,
  - an optional Lichess API token, if the explorer asks for one.
- **Engine and licenses**: Stockfish GPLv3 notice, source links and puzzle credits.
- **Your data**:
  - **Export backup** downloads a JSON file with your usernames, games, puzzle rating, puzzle history and runs.
  - **Restore from backup** imports such a file.
  - **Delete all games** and **Reset puzzle progress**.

> Browser storage is lost if you clear site data or switch browsers, so keep a backup (or sign in to sync). Backup
> files do **not** include engine reviews, your board annotations or the Chess.com sync state. Reviews can be
> regenerated, and the next sync re-fetches all months.

### Account and sync (optional)

**Settings → Account and sync.** Enter your email, type the 6-digit code you receive, and you are signed in. There are
no passwords.

- **What syncs**: games, engine reviews, board annotations, your usernames and puzzle progress (rating, history,
  Storm/Streak/Rush runs). Theme and review preferences stay per browser.
- **When**: automatically a few seconds after changes, when the app opens, every few minutes and when you come back
  online, plus a **Sync now** button. A cloud icon in the top bar shows the state.
- **Signing in on a new browser** downloads your whole cloud copy. When there is a lot of it, a dialog shows what is
  coming (games, reviews, annotations, puzzle results), the download size and an estimated time, then live progress
  with the time left. You can keep using the app meanwhile: **Continue in background** hides it, and the top bar shows
  the percentage until it finishes. An interrupted download resumes where it stopped.
- **Signing in on a browser that already has games** merges both libraries. Deleting games while signed in deletes
  them everywhere; **Sign out** keeps everything in that browser.
- **Delete cloud copy** and **Delete account** remove your data from the server.
- Analysis still runs only on your device. The server stores compressed data and never analyses it.

The backend is a small PHP + MySQL app in `backend/`; see [backend/SETUP.md](backend/SETUP.md) to run your own.

---

### Install and offline

Chess Stats is a Progressive Web App. In Chrome, Edge and other Chromium browsers, use **Install app** in the sidebar
or in Settings, or the install icon in the address bar. On iPhone and iPad, tap Share, then **Add to Home Screen** in
Safari. The installed app opens in its own window, with shortcuts to To review, Puzzles and Import.

A service worker saves the app and the Lite engines (about 5 MB) on first visit. After that, games, stats, openings and
reviews work with no connection. Puzzle shards you have played and the Full engine, once downloaded, are cached too.
When a new version is deployed, a prompt offers to reload; it never reloads on its own, so a bulk review is not
interrupted. Installing also asks the browser to keep the app's storage persistent, so your games are not cleared under
storage pressure.

## Privacy and network use

Without an account, your games never leave the browser. The only network requests are:

| Request | When | What is sent |
|---|---|---|
| `api.chess.com` | You start a Chess.com sync | Your Chess.com username |
| `explorer.lichess.ovh`, `tablebase.lichess.ovh` | Only if you turn on the explorer / tablebase in Settings | The board position (FEN), plus your Lichess token if you set one |
| Same origin `/engines/` | Loading Stockfish; Full NNUE is downloaded only when you choose it | Nothing |
| Same origin `/puzzles/` (or `VITE_PUZZLES_BASE`) | Opening puzzle pages | Nothing |
| Sync API (`VITE_API_BASE`, `api.chess.slowatcoding.com`) | Only if you sign in to an account | Your email to sign in; then your games, reviews, annotations, usernames and puzzle progress |

Fonts are self-hosted, and there is no telemetry. The service worker only caches the app's own files and makes no other
requests.

---

## Development

```
npm run dev          # dev server with COOP/COEP headers, http://localhost:5173
npm run build        # tsc --noEmit && vite build  -> dist/
npm run preview      # serve dist/ with the same headers
npm test             # vitest; includes a full import of games-data.json (about 100 s)
npx vitest run src/review/review.test.ts   # one file
npx vitest run -t "winPct"                 # tests matching a name
npm run openings     # regenerate src/openings/openings.json from lichess-org/chess-openings (network)
npm run engines      # re-copy Stockfish into public/engines/ (also runs on install, dev and build)
npm run puzzles      # build the puzzle shards (network)
npm run icons        # regenerate the PWA icons in public/ from public/favicon.svg
```

The optional sync backend runs on PHP 8.1+ and MySQL; for local work use XAMPP (see `backend/SETUP.md`):

```
C:\xampp\php\php.exe -S localhost:8080 -t backend/public backend/public/index.php
C:\xampp\php\php.exe backend/tools/smoke-test.php http://localhost:8080
```

- **Type checking** is `tsc` only. There is no separate linter.
- **Tests** are Vitest in the Node environment (`src/**/*.test.ts`). There are no component tests.
  - The engine is replaced by a fake `Analyser`, and network by a fake `fetch`.
  - `import.test.ts` imports the real Chess.com export `games-data.json` from the repo root through
    `fake-indexeddb`, so run tests from the repo root.
- **Generated, gitignored folders**:
  - `public/engines/` (Stockfish builds plus license files),
  - `public/puzzles/` (puzzle shards),
  - `.cache/` (the puzzle dump),
  - `dist/`.
- **Database schema** (`src/db/schema.ts`): to change it, add a new Dexie `version(n)` that restates every store.
- **Product and design references**:
  - `PRODUCT.md`: audience and positioning.
  - `DESIGN.md`: the "Board Green" visual system, tokens and shell.
  - `CLAUDE.md`: architecture notes for contributors and AI agents.

---

## Project layout

```
backend/               optional sync API: PHP + MySQL for shared hosting (SETUP.md is the setup guide)
scripts/
  copy-engines.mjs     copy Stockfish from node_modules into public/engines (+ GPL license, SOURCE.txt)
  build-openings.ts    build src/openings/openings.json from lichess-org/chess-openings
  build-puzzles.ts     stream the lichess puzzle dump into rating-band shards + meta.json
src/
  App.tsx, main.tsx    shell (sidebar, top bar, routes), router entry
  db/schema.ts         Dexie database and all data types
  pwa/                 service worker registration, update prompt state, install prompt, persistent storage
  import/              format detection, PGN normalization, fingerprinting, Chess.com client + sync, import worker
  openings/            position-based opening detection and the opening dataset
  stats/               pure stat functions over games
  charts/              hand-rolled d3 charts (rating, eval graph, move times)
  engine/              Stockfish builds, UCI wrapper, engine creation/fallback, Full NNUE download
  review/              analysis, classification, accuracy, coach, move tree, bulk review, explorer, PGN export, board, panels
  puzzles/             shard source, picker, solver, Glicko-2, runs, daily, stats, themes, store, trainer UI
  sync/                optional account sync: API client, sync engine, per-kind adapters, scheduler
  views/               Dashboard, Games, Openings, Import, Settings, Review, Puzzles, PuzzleThemes, PuzzleDashboard
  ui/                  shared components (icons, search, mini board, review queue, status)
  styles.css, theme.ts design tokens, light/dark theme
```

Routes are plain paths (`/games`, `/game/<id>/review`, `/puzzles/...`) using the History API. The host must serve
`index.html` for any path that is not a file (see Deployment). Old hash links (`/#/games`) are redirected on load.

---

## Deployment

`npm run build` produces a static site in `dist/`. To host it:

- **Send the cross-origin isolation headers** on every response, to enable the multi-thread engine:
  ```
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  ```
  Without them the app still works, but uses the single-thread engine.
- **Puzzles**: run `npm run puzzles` before building so `public/puzzles/` is copied into `dist/`. Or host the shards
  elsewhere and set `VITE_PUZZLES_BASE` at build time. A cross-origin puzzle host must send CORS and
  `Cross-Origin-Resource-Policy: cross-origin` headers, because the app runs with COEP `require-corp`.
- **Service worker**: serve `sw.js` and `manifest.webmanifest` with `Cache-Control: no-cache` (like `index.html`),
  so installed apps see new versions. Installing needs HTTPS (or `localhost`).
- **SPA fallback**: serve `index.html` for any request that is not a file, so deep links and refreshes work
  (Netlify `_redirects`, nginx `try_files $uri /index.html`, and so on). `npm run dev` and `npm run preview` do this
  already.
- **Apache / LiteSpeed hosts** (e.g. cPanel): `public/.htaccess` is copied into `dist/`. It sends the headers above and
  does the SPA fallback.
- **Sync API**: set `VITE_API_BASE` at build time (`.env.production` has the live URL) and add the app's origin to
  `cors_origins` in the backend config. See `backend/SETUP.md`.
- **Sub-paths**: for a host under a sub-path, set Vite's `base` in the config; the router basename, engine and puzzle
  URLs follow `BASE_URL`.

### Continuous deployment and releases

GitHub Actions deploy and release from `master`:

- **Deploy** (`.github/workflows/deploy.yml`): a push that touches the app tests it, builds it and uploads `dist/` to
  the web host over FTPS. A push that touches `backend/` runs the API smoke test against MySQL and uploads the API.
  Only changed files are uploaded. Puzzle shards, the server's `config.php` and `storage/` are never touched. If the
  database schema changed, the backend upload waits until you import the migration and run Deploy by hand. Set these
  repository secrets: `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`, `FTP_WEB_DIR` and `FTP_API_DIR` (the two target
  folders as the FTP account sees them, ending in `/`).
- **Release** (`.github/workflows/release.yml`): when a push to `master` carries a new `package.json` version with a
  matching section in `CHANGELOG.md`, it tags `vX.Y.Z` and publishes a GitHub Release with the web zip, the backend
  zip (when the API changed) and checksums.
- In Claude Code, `/release X.Y.Z` prepares a release: it bumps the version, writes the CHANGELOG entry, runs the
  tests and builds a local dry run in `releases/vX.Y.Z/`. Review it, commit and push to publish.

---

## Licensing and credits

- **Stockfish 19** ([sf_19](https://github.com/official-stockfish/Stockfish/releases/tag/sf_19)), via
  [stockfish.js 19.0.2](https://github.com/nmrugg/stockfish.js) by Nathan Rugg, is GPLv3. If you distribute the built
  app, you distribute Stockfish. Keep `public/engines/LICENSE-GPL-3.0.txt`, `SOURCE.txt` and the credits in Settings.
- **Openings** come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- **Puzzles** come from the [lichess.org open puzzle database](https://database.lichess.org/#puzzles) (CC0).
- **Opening explorer and tablebase** are provided by lichess.org (opt-in).
- **Font**: Onest, self-hosted via `@fontsource-variable/onest`.
