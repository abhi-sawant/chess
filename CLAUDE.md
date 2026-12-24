# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A local-first chess stats app (React 19 + Vite 8 + TypeScript 7, Tailwind CSS v4 + shadcn/ui, path routing via `BrowserRouter`). Games, settings, engine
reviews, annotations, Chess.com sync state, puzzle progress and opening practice live in IndexedDB via Dexie. Game review runs Stockfish
19 WASM in Web Workers in the browser. An **optional** account syncs data through a small PHP backend in `backend/`;
the app must keep working fully offline and signed out, and analysis never moves to the server.

Network calls the app makes:
- **lichess opening explorer and tablebase**: opt-in, in Settings or in place in the Explorer tab. They send the position
  FEN to `explorer.lichess.ovh` / `tablebase.lichess.ovh`; the explorer also sends which rating bands and speeds to count (Lichess games; by default the bands around the
  user's own rating) and the user's optional Lichess API token as a Bearer header (the tablebase never does).
- **Chess.com sync**: started by the user, or by the opt-in "Check for new games when the app opens" (Settings, off by default). Sends the username only, to `api.chess.com`.
- **Lichess sync**: started the same two ways. Sends the username and the user's Lichess API token (required: the game export
  404s anonymously) to `lichess.org/api/games/user/...`, in two requests (correspondence games have their own).
- **Scouting** (`/scout`): only with its button. The recent public games of another player, with the same requests: the name to
  `api.chess.com`, or the name and the user's token to `lichess.org`.
- **Same-origin static files**: the page chunks, the on-demand Full NNUE engine download, the puzzle shards and their `meta.json`, and the service
  worker's precache of the app shell and Lite engines.
- **Account sync** (`VITE_API_BASE`, production `https://api.chess.slowatcoding.com`): only when signed in. Sends the
  email (sign-in), then the user's games, reviews, annotations, stars and lessons, usernames, puzzle progress, opening practice, repertoire, saved analyses and
  preferences as gzip blobs, with a Bearer token, minus what this browser leaves out (Settings). Nothing is sent while signed out.

Anything else (games on lichess or Chess.com, the token page, the changelog) is a link that opens only on a click.

**Keep this file current.** Whenever a change adds, changes or removes a feature, module, command, data table,
storage key, network call or convention described here, update CLAUDE.md in the same change. If a rule here no longer
matches the code, fix or remove the rule rather than leaving it stale. Update `README.md` too when the change is
user-visible.

`PRODUCT.md` (audience, positioning) and `DESIGN.md` (visual system, tokens, shell layout) are the product and design
references. `future-enhancements.md` lists work that is planned but set aside: add an entry when something is deferred,
and remove it when it ships. Keep UI changes consistent with them.

## Commands

```
npm install              # postinstall copies Stockfish builds into public/engines/
npm run dev              # http://localhost:5173 (also the "chess-stats" config in .claude/launch.json)
npm run build            # tsc --noEmit && vite build
npm run lint             # eslint, warnings fail (lint:fix applies the automatic fixes)
npm run format           # prettier --write . (format:check only reports)
npm run preview          # serve dist/ with the COOP/COEP headers
npm test                 # vitest run; includes a full import of games-data.json (~100 s)
npx vitest run src/review/review.test.ts          # one file
npx vitest run -t "winPct"                         # tests matching a name
npm run openings         # regenerate src/openings/openings.json and lines.json from lichess-org/chess-openings (network)
npm run opening-data     # rebuild src/openings/opening-data.json: move popularity + common mistakes (network, Lichess token, hours; resumable)
npm run opening-data -- --only italian-game   # just some openings (trial; overwrites the file with those only)
npm run endgame-solutions # replay the basic endgames into src/play/solutions.json (network for the tablebase; `-- --only queen-rook`)
npm run engines          # re-copy node_modules/stockfish/bin -> public/engines (runs before dev/build too)
npm run puzzles          # download the lichess puzzle DB (~310 MB, cached in .cache/) -> public/puzzles shards (network)
npm run puzzles -- --limit 50000   # quick partial build for development
npm run icons            # regenerate PWA icons in public/ from public/favicon.svg (pwa-assets.config.ts)

# sync backend (XAMPP's PHP; MySQL must be running, see backend/SETUP.md)
C:\xampp\php\php.exe -S localhost:8080 -t backend/public backend/public/index.php   # also "chess-stats-api" in launch.json
C:\xampp\php\php.exe backend/tools/smoke-test.php http://localhost:8080             # end-to-end API test (log mail driver)
C:\xampp\php\php.exe backend/tools/limits-test.php                                  # the limits with small numbers (database only)

/release 0.2.0           # Claude Code skill: bump version, write CHANGELOG, test, build releases/v0.2.0/ (no commit)
```

Tests run in the `node` environment (`src/**/*.test.ts` only, no component tests). `import.test.ts` uses
`fake-indexeddb/auto` and reads `games-data.json` from the repo root (a large real Chess.com bulk export used as a
fixture), so run vitest from the repo root. Other tests inject fakes (a fake `Analyser` engine, a fake `fetch` for the
Chess.com client, injectable deps for the bulk-review runner) instead of real Stockfish or network.

`demo-data.json` (repo root) is the reusable test dataset: 2,423 real Chess.com games (the `games-data.json` shape) with
the user as `testuser` and every opponent replaced by a stable `player_xxxxxxxx` alias (name, `@id`, uuid, PGN tags and
Termination). When you need real games to test with (importing, stats, the UI, the review flow), use this file. Don't
generate games, and don't edit or regenerate it. Import it with username `testuser`. For stats tests, `src/stats/demoFacts.ts` reads it as `GameFact[]` in a fraction of a second.

Formatting and linting: run `npm run format` and `npm run lint` before finishing a change: `deploy.yml`
runs `format:check` and `lint` before the tests, and a failure stops the web deploy.
- Prettier (`.prettierrc.json`): 120 columns, single quotes. `.prettierignore` skips Markdown, `public/` and
  generated JSON.
- ESLint (`eslint.config.js`, flat config): type-aware typescript-eslint, React hooks and React refresh rules. Prefix
  a deliberately unused name with `_`. Fix a finding rather than disabling it. Don't read or write refs during render:
  use `useEffectEvent` for the latest values inside an effect, or a layout effect that updates the ref.
- Two TypeScript versions are installed on purpose. `tsc` is TypeScript 7 (`@typescript/native`). The `typescript`
  package is an alias for TypeScript 6 (`@typescript/typescript6`), because typescript-eslint needs the JavaScript API
  that 7 does not have. Go back to a single `typescript` once typescript-eslint supports 7.

`scripts/build-puzzles.ts` uses `zlib.createZstdDecompress`, so the repo needs Node 22.15 or newer (`engines` in
`package.json`); it is developed and deployed on Node 26.

## Architecture

**Data layer: `src/db/schema.ts`.** A single Dexie DB `chess-stats`. To change the schema, add a new `this.version(n)` block that restates all stores. Never edit older versions.
- Tables with the user's data: `games`, `imports`, `settings`, `reviews`, `annotations`, `gameMarks`, `openingDrills`, `repertoire`, `analyses`,
  `puzzleAttempts`, `puzzleRuns`, `puzzleCards`, `puzzleSets`. Derived and local only: `gameFacts`, `reviewFacts`, `puzzleDays`, `positions`. Site data and
  sync state: `chesscomMonths`, `chesscomStats`, `lichessSync`, `deletedGames`, `scouts`, `syncMeta`, `syncState`.
- `gameFacts` has one slim row per game (`db/gameFacts.ts`: the fields the stats read, plus `reviewed` 0/1, the folded search text `q` and the move
  count `plies`; no PGN or moves). The Games list, its search, the To review queue and the sidebar counts all run over it (compound indexes) and load only
  the page shown from `games`, which keeps just its key as an index (every extra index is paid on each insert). `ensureFacts` rebuilds the facts if the
  row counts ever differ.
- **Every write to `games` must go through `addGames` / `putGames` / `deleteGames` / `clearGames`, and every write to `reviews` through `putReviews` /
  `deleteReviews` / `clearReviews`, all in `db/gameFacts.ts`**: they update the facts (including `reviewed`) in the same transaction (a Dexie hook can't:
  implicit transactions only cover the written table). A transaction around `addGames` / `putGames` needs all of `gameTables(db)`. Both also repair
  impossible dates (`import/dates.ts`). `clearGames` clears `chesscomMonths`, `lichessSync` and `deletedGames` too, so the next site sync starts over.
- `deleteLibrary` is "Delete all games": everything in one transaction (puzzles on repeat made from games too, so `forgetSynced` gets `puzzleCard` as
  well), after Settings stopped the bulk review and the imports.
- **To delete some games use `removeGames`**: also their reviews, annotations, marks and puzzles on repeat, and it returns what `restoreGames` needs to undo
  it (not above `canUndo`). `deleteGames` notes every game in `deletedGames`, which a site sync skips (`openImport` `skipDeleted`; a full
  download or a file brings them back, and any `putGames` / `addGames` clears the note). The UI goes through `ui/RemoveGamesDialog.tsx` and
  `deleteForUser` (`ui/removedGames.ts`), whose Undo bar (`ui/UndoRemoved.tsx`, in `App.tsx`) stays until the games are back; it also takes them
  out of a running or paused bulk review (`drop`). **Undo this import** (`ui/ImportHistory.tsx`) finds the games by `importId` (`gamesOfImport`, a scan).
- Never load every review or every full game (`toArray()` on `games` or `reviews`); page by key, or use the facts.
- `settings` rows are keyed: `usernames`, `puzzleRating`, `bulkQueue` and `factsVersion`.
- Indexes with a purpose: `reviews.createdAt` and `annotations.updatedAt` are change stamps for the sync, `reviews.version` finds outdated reviews and
  `reviews.scored` those still missing their saved scores, without loading them.
- Views read data reactively with `useLiveQuery` (see `src/useGames.ts`).

Small UI preferences are in `localStorage`, not Dexie. Each module owns its key, all prefixed `chess-stats:`:
- `theme` in `theme.ts`. The inline script in `index.html` reads this key before first paint, so the two must stay in sync. Open tabs follow a change made in another.
- `review-prefs` (engine, depth, pool mode, default review method) in `engine/prefs.ts`.
- `review-speed` (measured review speed per engine, depth and pool mode) in `engine/speed.ts`.
- `review-ui` (sounds, arrows, badges, board colour, coordinates, colour-blind safe palette, eval bar, live engine arrows, compact move list, key moments of your own moves only, autoplay speed, explorer with its rating and speed choice, tablebase, Lichess token) in `review/uiPrefs.ts`.
- `puzzles` in `puzzles/prefs.ts`.
- `puzzle-open` (the training puzzle on the board, per angle, until it counts) in `puzzles/openPuzzle.ts`.
- `guess` (the last game of Guess the move: its guesses, also when finished) in `puzzles/guess.ts`; `spot` (blunders asked already, and the count found) in `puzzles/spot.ts`.
- `page-size` (rows per page) in `ui/pageSize.ts`.
- `backup` (last export, reminder dismissed) in `ui/backupReminder.ts`.
- `play` (engine strength, endgame results) in `play/store.ts`.
- `analysis` (the analysis board: move tree, drawings, and `saved`, the id of its row in `analyses`) and `analysis-at` (the position looked at) in `review/analysis.ts`; `analysis-setup` is the position being set up, as a FEN. `analysis-kept` is of older versions: `adoptOldKept` moves it into `analyses`. The moves are
  written only when they or the drawings change, and another tab's save is taken over (`changedElsewhere`).
- `new-games` (check on opening, review after a sync, last check) in `import/newGames.ts`; of one browser only, so in neither the backup nor the sync.
- `account` (sync sign-in token, email, user id) and `sync-notice` (why sync stopped by itself) in `sync/account.ts`.
- `sync-off` (what this browser leaves out of the sync) in `sync/choices.ts`.
- `errors` (the last 10 uncaught errors) in `errorLog.ts`, stored without addresses, tokens, positions and moves (`withoutPersonal`).
  `sync/signInDraft.ts` keeps the sign-in step in `sessionStorage` (`sign-in`), `ui/scrollMemory.ts` the scroll positions (`scroll`).

**Backup: `src/backup.ts` (used by `views/Settings.tsx`).** Export always goes through `downloadBackup`
(`ui/backupReminder.ts`), which also records the export; `needsBackup` there decides when Overview shows `ui/BackupCard.tsx` (signed out only).
Export/restore is newline-delimited JSON (`.jsonl`),
`version: 5`: a header line (usernames, puzzle rating, record counts, `prefs`) then one `{"t": kind, "v": record}` line per game, review,
annotation, puzzle run and attempt, practised opening line (`drill`), star or lesson of a game (`mark`), missed puzzle on repeat (`card`), puzzle set (`set`), repertoire move (`repertoire`) and saved analysis (`analysis`). It is written and read a page at a time (Blobs per page, a streamed reader), so a 50k
library never becomes one giant string. Restore also accepts `version: 3` and `4` and the old single-object `version: 1` and `2` files.
**Restore only merges**: it goes through the sync adapters (`sync/kinds.ts`: same keys, stamps and `resolve`), adds what is
missing and keeps the newer copy, so it can never delete or age a record here or, after the next sync, in the cloud. Usernames
are merged and all games re-matched at the end. `inspectBackup` counts a file's records for `ui/RestoreDialog.tsx`, which asks
first; unreadable lines are skipped and reported, and the header's counts tell what a cut file lacks. The backup does
not include Chess.com/Lichess sync state or account sync state (restored rows are picked up by the next account sync
like any other write). `backupPrefs.ts` lists the `localStorage` keys in `prefs` (preferences, endgame results and the analysis board; never the sign-in, the
Lichess token or what is about one browser); a restore only fills in what was never set. If you add user data that should survive a restore, extend both export and restore and bump
the version.

**Import pipeline: `src/import/`.** `runner.ts` is a singleton outside React (`importRunner()`, `useImport()`): it runs one import at a time in
`import.worker.ts`, so an import survives in-app navigation, and holds its progress, **Cancel** (what is stored stays) and result.
`ui/ImportStatus.tsx` shows it in the sidebar (`compact` in the top bar), `ui/ImportResult.tsx` on the Import page. The worker takes text, files,
a Chess.com username or a Lichess username and token. `startAll` runs several syncs one after the other as one task (`all`) with one result
(`combine`); with `auto` it stays silent unless it finds games or fails for a lasting reason (`ImportState.passing` = no connection, or another tab imports).
**Get new games** (`import/newGames.ts`, button `ui/GetNewGames.tsx` on Overview and Games) syncs your own names that this browser synced before
(`syncedAccounts`; Lichess only with a token). `startNewGames` (from `main.tsx`) does the opt-in check on opening (`checkDue`: online, at most
every 30 minutes) and the opt-in review of new games after a sync (`toAutoReview`: newest 50, Balanced mode, through the bulk runner, whose lock keeps
it from starting while another tab reviews). Without that, `ReviewNewLosses` offers the new losses (`ImportSummary.addedIds`) that are in the To review queue. Settings: `ui/NewGamesCard.tsx`.
The worker then does this:
- `detect.ts` `extract()` auto-detects the input. It accepts PGN (one game or many), one Chess.com month
  (`{"games":[...]}` or a bare array of its games), or an object of months keyed by archive URL (the `games-data.json` shape). `extractFiles` reads each file on its own (kind `mixed` when they differ) and reports an unreadable one by name.
- `importer.ts` `openImport` is a session: `add(items)` stores a batch and updates its line in `imports`, `finish()` matches the games
  again if the usernames changed meanwhile (each batch reads them afresh). `runImport` is one whole text or set of files. The syncs add a month
  (Chess.com) or 200 games (Lichess) at a time and move their resume point after each, so stopping loses nothing.
  The worker holds the Web Lock `chess-stats:import`, so two tabs import one after the other; `readFile.ts` reads files (gzip too) and
  `importError.ts` words the errors. An `imports` row says `finished: false` until its import ends, and holds the `error`, `skipped` and
  `updated` counts and the failed and skipped games; `ui/ImportHistory.tsx` shows them. Duplicates are only listed in the summary (`known`).
- `gameTags.ts` reads the tags without replaying: `quickId` finds known games by key before parsing, `timeClassFromControl` (Chess.com's own
  limits for its games, only `1/seconds` is daily, stages are summed) and `repaired`, which `putGames` / `addGames` / `refreshFacts` apply to
  correct stored games. `termination.ts` reads the ending. `fillGame.ts` fills missing clocks, notes, ratings and end times of a known game from a
  richer copy, and overwrites nothing.
- `normalizeGame.ts` turns PGN (+ optional Chess.com API object) into a `Game`. It throws `SkipGame` for rejects (`unreadable` = counted as failed, otherwise as skipped), including any start position
  other than the normal one (`SetUp` tag or not). `replay.ts` gets the moves and the opening from chess.js's own replay by hooking two of its
  private methods (3 replays became 1); if the counts don't add up it falls back to the slow way. Run `importer.test.ts` after a chess.js upgrade.
- `dates.ts` `playedAtOf`: a PGN without a full date keeps the month or year it has (`Game.partialDate`: `month`, `year`, or `none` = stored as
  1970), never the import time. Show dates with `dayLabel`; the review queue skips these games.
- `Game.id` is a fingerprint (`fingerprint.ts`) of players, start time and moves. So the API form and the bare PGN of the
  same game dedupe to one id. A game also counts as a duplicate when its link (`gameLink.ts`, `GameFact.link`) and moves equal a stored
  game's, because downloaded files can lack the start time.
- Openings come from `openings/detectOpening.ts`, a position (EPD) lookup in `openings.json`, so transpositions work.
  The platform's own opening name is kept only as `sourceOpening`. The table is large (~500 KB): pages that need only a family name import
  `openings/family.ts`, and `deriveMine` / `rederiveAll` live in `import/deriveMine.ts` / `import/rederive.ts`, so it stays out of the first load.
- Chess.com sync. `chesscom.ts` is the Published-Data API client: serial requests, retries on 429 and network errors,
  and no custom headers, so there is no CORS preflight. `chesscomSync.ts` `runChesscomSync` fetches only the months
  not yet fetched after they ended (`db.chesscomMonths`; `full` ignores that). It imports each month as it arrives, as kind
  `chesscom-sync`, and stores `/stats` in `db.chesscomStats`, which `ui/ChesscomRatings.tsx` shows on the Dashboard.
  It also adds the username to Settings, unless `mine` is false: `ui/SyncForm.tsx` asks "Is X you?" the first time a name is synced (both sites).
- Lichess sync. `lichess.ts` streams `GET /api/games/user/{name}` as NDJSON (`pgnInJson`, `sort=dateAsc`, token as
  Bearer, so it is CORS-preflighted; a 429 waits a minute). `lichessSync.ts` `runLichessSync` resumes from
  `db.lichessSync.since` (newest `createdAt` + 1, advanced only after the games are stored; oldest-first order keeps a
  broken stream safe) and imports as kind `lichess-sync`. A correspondence game can end long after newer ones, so those are asked for
  separately, from `CORRESPONDENCE_OVERLAP` (12 weeks) before the last such check (`lichessSync.correspondence`), and known ones are dropped. The token comes from
  `review/uiPrefs.ts` in the Import page card and travels in the worker message, because workers can't read `localStorage`.
- Scouting. `scout.ts` `scoutPlayer` fetches up to `SCOUT_GAMES` of a player's newest games (Chess.com: at most `SCOUT_MONTHS`
  months) and stores them as facts from that player's side in one `scouts` row (schema v21). Keep that table out of `games`, the
  statistics, the sync (`KIND_OF`) and the backup: it is somebody else's data. `views/Scout.tsx` (`/scout?site=&name=`, links from
  `ui/scoutHref.ts`) shows and deletes it; the address only fills in the form, a fetch always needs the button.
- Files opened with the installed app: `file_handlers` in the manifest points .pgn at `/import`, where `onLaunchFiles`
  (`pwa/launchFiles.ts`, Chromium's `launchQueue`) puts them in the file card. They are offered, never imported at once: a
  reload hands the same files over again.
- `deriveMine()` fills the `my*` fields (`myColor`, `myResult`, `myRating`, `opponent`, ...) from the usernames in
  Settings. `rederiveAll()` re-runs it over all games when usernames change. Games with no matching username have no
  `myResult` and are excluded by `stats/applyFilters` and most views. `import/rederive.ts` pages through the games by key
  and rewrites only those whose `my*` fields changed.

**Stats: `src/stats/index.ts`.** Pure functions over `GameFact[]` (a `Game` also fits): filters, summary, rating series, monthly,
endings, opening tree. A correspondence game counts for the rating when it ends (`GameFact.endedAt`, `ratedAt`, `ratingOrder`), not when it
starts. A PGN that doesn't say how a game ended is "Not recorded" (`endingOf`), never a resignation.
Ratings from Chess.com, Lichess and PGN are different pools: never merge them into one series. `ratingByPlatform`
gives one series per site and account (`GameFact.account`: two usernames on one site are two pools, `accountKey`; named only when
`sharedSites` has the site), and the Overview rating card draws one line for each, a site's second account dashed, with `smoothRatings` (12 rated days or more) in bold over it. No forecast. The line shows the rating
after each game (`currentRating`: Lichess PGNs give the one before, so `ratingAfter` adds its rating change). Its `summary` (peak, change) comes from every rated game, not the
daily series, the change starts from the rating before the first game in view, and a colour filter does not hide the peak. They are consumed by `views/Dashboard`, `Openings` and `Insights` (the Games list uses `gamesQuery.ts`).
Casual games (`GameFact.rated === false`, from the site's flag stored at import or a Lichess PGN's Event tag; unknown counts as rated,
`isRatedGame`) count in scores but never in ratings, expectations or performance, and the **Rated only** filter leaves them out.
`db/ratingFacts.ts` works out these three facts. Days, months and date filters are in local time: use `stats/dates.ts` (`localDay`,
`localMonth`, `dayStart`), never a slice of `playedAt`, and skip games without a known day there (`hasDay`, `hasMonth`). Write a full
date with `dayLabel` (`import/dates.ts`). A PGN with a day but no time is stored at
midnight UTC (`isDayOnly`): it keeps that day in every time zone and is left out of the stats by hour and the sittings
(`hasTime`). While `refreshFacts` runs, `readFacts` (`db/useGameFacts.ts`) hides `account`, or one account would show as two.
The Overview, Insights and Openings pages share their filters (`ui/StatsFilters.tsx` controls, in the Filters popover). They live in the URL (`time`, `site`, `color`,
`rated`, `range`, `from`, `to`; `ui/filterStore.ts` reads and writes it), and a module store carries them when a plain link leads from one page
to the other.

**Insights: `views/Insights.tsx` (`/insights`) + `src/stats/insights.ts`.** Pure functions over `GameFact[]`, like the
stats. Results are a score (draw = half) compared with the Elo expectation of each game (`scoreRow`: `pct`, `expPct`,
`diff` in percentage points over the rated games). Chess.com facts hold ratings from *after* the game (checked on
`demo-data.json`: the change matches that game's result), so the page first runs `preGameRatings` over all your games
(before filtering): your rating before a Chess.com game is your previous game's in the same time control and account, the
opponent's moves back by the same change (10 points at most, `MAX_OPP_CHANGE`: your own swings are bigger while your rating settles), and the first game of a pool (or a jump over 100) counts as unrated. Lichess
and PGN ratings are pre-game already. The Overview's score by opponent uses the same pre-game ratings; anything that
compares two ratings must. `withSittings` also runs over all your games before filtering and gives each its place in its sitting and the
results before it (`sit`), so a colour or time control filter doesn't cut sittings apart. `repertoire` compares an opening with your
usual score with that colour, because the ratings know nothing of the first move. Expectations sum across pools; performance ratings don't, so
`performanceByPool` gives one per site, account and time control. `MIN_GAMES` (10) is the floor below which a group is dimmed
and never ranked. Shared UI: `ui/ScoreBars.tsx` (score bar + expectation tick + difference), `ui/WeekHeatmap.tsx` (the square pointed at, tapped or reached by arrow keys is described under the grid),
`ui/Kpi.tsx` (`KpiGrid` around `Kpi` cards), `ui/ShowAll.tsx` under a list cut to its first rows, `ui/LoadingStats.tsx` while facts load or when reading them failed,
formats and counts in `ui/format.ts` (`count_`, `games_`: "1 game", "2 games"). A difference from the expectation shows only when most games of the group are rated (`mostlyRated`).
The page is a shell with tabs (`?tab=`, listed under Insights in the sidebar, `ui/subPages.ts`) over `views/insights/`: `ResultsTab.tsx`, `WhenTab.tsx` (`when`) and
`OpeningsTab.tsx` (`openings`) on the facts, `QualityTab.tsx` (`quality`, the reviews, with a view-only `MethodPicker`) and `TimeTab.tsx` (`time`, shown as
"Clock", `stats/timeInsights.ts`). `clockLeadScores` compares with your average in games that reached move 20, not with the ratings.
- **Numbers open their games** (Overview, Insights, Openings): `useGamesHref` (`ui/filterStore.ts`) gives a Games link with the page's
  filters plus what else the number was made with, and `ui/GamesLink.tsx` draws it (thin underline; plain text at 0). The list must hold
  exactly the games counted: link only what `GamesFilter` can express. `ScoreBars` takes `gamesOf`, `Kpi` takes `to`, `MonthChart` `onPick`.
- **Change from the period before: `stats/compare.ts`** (pure, tested). `previousPeriod` is as many days right before those in view, with the
  same filters (none for all time); `change` needs `MIN_COMPARED` (30) values on both sides and says whether the move is `sure` (95%), which is
  what `KpiChange` colours. Review figures are compared only when neither period has a `reviewBias`.
- **Findings: `stats/findings.ts`** (shown by `views/insights/Findings.tsx` at the top of the Results tab). Each
  comparison is a `Candidate` (a group with the rest, with the Elo expectation, an opening with your usual, your accuracy in a phase
  with your opponents') and needs `FINDING_MIN` (20) games on both sides. `keep` corrects for how many were compared (Holm's method:
  random results give any finding in about 5% of cases, checked by `demo.test.ts` on shuffled games). Times of day, weekdays, tilt and long
  sittings compare how far each side is from its expected score (`againstRest`), so stronger opponents at some hour are no finding. It drops differences
  under 5 points (3 for accuracy, 2 errors per 100 moves for quick moves). Pass every comparison to it, also the ones that say nothing. The others (losses on
  time, converting and saving games, clock use, errors in time trouble) have their own fixed thresholds
  there instead. All are ranked by `weight`, top 5.
  Each finding has one `action` link (a trainer, its games, a part of the tab), or else links to its tab.
  Add a finding there with a test, never as a one-off sentence in a tab.
- **Clock facts: `db/clockFacts.ts`.** `toFact` stores `GameFact.clk` (base, increment and per side: clock at the end,
  the lowest, the ply it first fell into time trouble (losing on time counts), the clock after moves 10/20/30/40), parsed from `%clk` with
  `review/clocks.ts`. Time trouble is `troubleAt(base)`: a tenth of the base, at least 10 s. Clock stats use shares of
  the base so time controls can be mixed. When `toFact` gains a field, bump `FACTS_VERSION` in `db/gameFacts.ts`:
  `refreshFacts` (first in `scores.worker.ts`) rewrites every fact once, 100 games per transaction with the facts worked out before it, keeping
  `reviewed`, and records it in the `factsVersion` settings row. A tab left open after an update still runs the older
  code (`pwa/pwa.ts`), so older code never rewrites facts or scores of a newer version (`aboveOrEqual`, not `equals`),
  and `writeFacts` lowers `factsVersion` to its own so the newer app refreshes what it wrote.
- **Game shape: `db/shapeFacts.ts`.** `GameFact.shape`: the side each player castled to, the ply the last queen came off and the
  endgame that lasted longest (at most two pieces a side, 6 half-moves or more), from the moves alone. `stats/gameShape.ts` groups the
  score by it and is the Games filter `shape` too, so the counts agree.
- **Review facts: `review/reviewFacts.ts`, table `reviewFacts` (schema v15).** One slim, derived, local-only row per
  review (never synced or backed up): per method and per side (both kept, so a username change needs no rebuild) the
  accuracy, phase accuracy, ACPL, error counts, errors and moves per phase, the first error and the moves and errors
  made in time trouble and by thinking time (`thinkBucket`: under 3, 10 and 30 s or more; book moves and recaptures left out), from the PGN's clocks; and, on lichess's win%
  scale, White's win% at the end and after move 10 and 15, when each side first stood winning (`WINNING`, 80%) and its biggest
  give-away after that. Also the named reasons of the errors (`why`, packed by `review/reasonKinds.ts`: only add kinds at the end of
  `COUNTED_REASONS`) and the opponent's blunders with those punished (`gifts`, `punished`: the reply kept half of the win% or more).
  Finding the reasons is about half of the work, some 0.1 s per review. `stats/patterns.ts` sums them up for the "Kinds of mistakes" card
  (`views/insights/PatternsCard.tsx`), which must keep saying how many mistakes have no named reason; its links use the Games filter
  `pattern` (`missed-fork.lichess`, `unpunished.lichess`). `buildReviewFact` replays the game once for all methods (`judgeAllMethods` in
  `buildReview.ts`, which `reviewScores` uses too). `fillReviewFacts` runs in `scores.worker.ts` after the scores
  filler (same triggers): `reviewFactsWork` compares the `createdAt` and `v` indexes of `reviews` and `reviewFacts`
  (keys only) to find stale facts and orphans. Bump `REVIEW_FACTS_VERSION` when a fact's fields change. The page reads
  them through `db/useReviewFacts.ts` (a shared store like `useGameFacts`; both are built on `db/factsStore.ts`, which keeps the last rows when a read fails and offers a retry) and `stats/reviewInsights.ts`, with the
  default review method until another is picked on the tab. `reviewBias` tells when the reviewed games have another win/loss mix than the view (the To review queue
  offers only losses): the accuracy, conversion and saved-position figures and findings are then left out, and the Play quality tab offers to
  review a `balancedSample`. `weakestPhase` ranks phases by the accuracy gap to your opponents, not by your own errors.

**Charts: `src/charts/`.** Hand-rolled d3 (`TrendChart.tsx` for values over time), with the svg hidden from screen readers and its numbers in a
`ChartTable` instead. Axis labels come from `ticks.ts` (pure, tested), and tooltips go through `bindTip` (`useWidth.ts`), which also handles taps.

**Reading games.** Plan for ~100k games: the Games table reads one page at a time from IndexedDB through `src/gamesQuery.ts`, never the whole library.
- Whole-library stats (Dashboard, Openings, Insights) read `useGameFacts()` from `db/useGameFacts.ts` (a shared store, oldest first, reloaded at most every
  1.5 s while writes stream in, later when a read is slow, not a live query; read in pages, because a read of the whole table holds up every write to it for a second in a library of 50,000), never full games; stats functions rely on that order but still sort if handed unsorted input. Load a
  single full `Game` with `db.games.get(id)` when one is needed (the board, an opening's move list). Don't add a hook that loads every full game.
- The app shell's counts and the "To review" badge are index queries (`useGamesCount`, `useReviewQueueCount`, `useOpeningCount`). There is no set of
  reviewed ids anywhere: read `GameFact.reviewed`. `[platform+account]` counts the games per username (`ui/usernames.ts`).
- `ui/reviewQueue.ts` defines the "To review" queue: unreviewed losses from the 30 days before the newest game, without games of under 10 plies unless
  they ended in mate (`worthReview`). It feeds the sidebar badge, the Dashboard card and `Games?review=todo`.

**Games list: `views/Games.tsx`, `src/gamesQuery.ts`, `src/gamesFilter.ts`.**
- The filters for time control, result, platform and review status pick a compound index on `gameFacts` (newest first; count and offset come from the
  index). The platform has its own index, used when it is the only filter, and is otherwise tested while the cursor walks. Search needs every word, in any
  order, in the facts' `q` text (`searchText.ts` folds case, accents and punctuation on both sides, also for the global search; the input is
  debounced); `q` holds only the opponent's name for your own games. `opponent` (`?vs=`) is an exact name.
- Colour, dates, ending, opening, variation, time trouble, shape, rated and mine have no index: `rowTests` tests the rows, and must count as the stats
  do (`gamesStats.test.ts` compares the two). Every Games filter is set in the one "Filters" popover and shown as a chip while in use (`ui/GamesFilters.tsx`); only the search (and the To review status) has a control in the header. Filters that need
  another table (`star`, `notes`, `pos` a position, `pattern` a kind of mistake) are `otherTests`; the last two have no control, only links and a chip.
- `findGames` returns the count, and for a filter no index answers also the ids, so one scan serves every page. Only the page's ids are then loaded from
  `games`; `accuraciesOf` reads their accuracies from `reviewFacts`.
- The filters, the search and the page live in the page's URL (add a filter to `FIELDS` in `gamesFilter.ts`), with the scroll position kept in memory; the
  review page's back button uses `backToGames()`. A new search, filter or page starts at the top of the list. To review ignores the filters its page hides
  (`effectiveFilter`). The time control 'other' is offered only when the library has such games. The footer is
  `components/ui/data-table-pagination.tsx` (sizes 5-100, default 25).
- **A number that opens its games** links with `gamesHref({ ...statsGames(f), ... })` (`statsGames` turns stats `Filters` into Games ones and adds
  `mine=yes`, because stats count only your games).
- **Stars and lessons**: `gameMarks` (`db/gameMarks.ts`) has one row per game with a star or a short lesson, and none for the others; write it
  with `saveMark` (it never locks `games`, which background work can hold for seconds). It is a table and sync kind (`gameMark`) of its own because an
  older app would drop unknown fields of an annotation; `mergeMarks` keeps a star or lesson that only one device has. UI: `review/ui/GameMark.tsx` on the
  review page, icons in the Games list. "With notes" is a lesson or `hasNotes` of the annotation, never just an annotation row.
- `ui/HeadToHead.tsx` is the line above the games against one opponent (`headToHead`), whatever the other filters are.
- **Export** (`gamesExport.ts`, in `gamesExport.worker.ts`; `ui/ExportGamesDialog.tsx`) writes the selection or the whole filter as one PGN, plain or
  annotated, a page at a time.

**Global search: `ui/Search.tsx`** (a combobox) walks the facts too. `ui/searchHits.ts` ranks families, openings, opponents and pages, and
`ui/searchTraining.ts` adds opening courses and puzzle themes (your own hits don't wait for the course download: `showHits`). That module and the course
names (`courseNames`, from `lines.json`) load with the first search, never with the app.

**Openings page: `views/Openings.tsx`.** The list shows the top 60 families until "Show all", with the score; rows under `MIN_GAMES` games are greyed and
never red. Above 1180px its two cards fill the window and scroll on their own, and with no `?sel=` the details show the most played family; narrower, the
details appear above the list only after a pick. Every pick adds a history entry (Back returns to the list, or to the opening before).
`&sort=score|points` / `&up=1` hold the order (`sortOpenings`: by score or points, openings under `MIN_GAMES` last). Points (`gamePoints`, `openingPoints`
in `stats/insights.ts`) are the score against the ratings and your usual score with that colour, added up, as `repertoire` compares them; so the page runs
`preGameRatings` first. `openings/OpeningInsights.tsx` shows the Insights numbers and the points over time in the details. `&only=line` picks the games
that reached no named variation of the family.

**Engine: `src/engine/`.**
- `engines.ts` defines the three builds: `lite` (the default), `lite-mt` (multi-thread, needs SharedArrayBuffer) and
  `full` (~94 MB, opt-in).
- `uci.ts` `UciEngine` is a promise wrapper over the Stockfish worker speaking UCI. Commands are serialized through an
  internal chain. `parse.ts` parses UCI output.
- `createEngine.ts` falls back to `lite`, with a notice, when `lite-mt` or `full` can't start. Reviews ask for it
  `strict`: a review never silently uses another engine than the one it records (except `lite-mt`).
- A dead engine never hangs its caller: `UciEngine` rejects every waiting and later search once the worker crashed, was
  terminated, or stayed silent past the search's limit (`OVERDUE_MS`, then a `stop`, then `STOP_MS`); streams get `onError`.
- `reviewEngine.ts` holds how reviews run engines: `reviewPoolSize(id, mode)` (mode `maximum`, the default: logical
  cores minus 1, up to 16, phones too; `balanced`: cores minus 2, up to 8, phones 4; `lite-mt` 1 in both),
  `reviewLimits` (node limit per depth plus a time safety net) and `createReviewEngine` (16 MB hash for Lite and Full).
  Full's pool (`fullPoolSize`) follows memory: a quarter of `navigator.deviceMemory` at a measured ~350 MB per engine,
  capped at half the logical cores (its big network stops scaling at the physical cores) and 8. Without
  `deviceMemory` (Firefox, Safari) or on a phone it stays at 2: a tab that runs out of memory is killed, review and all.
  Measured: many single-thread engines beat one multi-thread engine by a wide margin, which is slower than one thread
  at the same depth. The limits were checked against a much deeper search; re-check accuracy before lowering them.
- `speed.ts` learns the wall time per position from bulk runs (browsers don't expose the CPU model). An unknown device
  gets a two-second test of the whole pool, shown as a range. Each speed saves the pool size it was measured with
  (`pool`; absent means 2 for Full); a different pool now makes it a rough, scaled estimate until a run replaces it.
  Never go back to hardcoded seconds per position.
- `fetchEngine.ts` downloads and caches the full wasm in Cache Storage. `engineDownload.ts` (`fullEngine`) is the one
  store around it, outside React: progress and Cancel survive a page change and two downloads can't run at once.
- Multi-thread requires COOP/COEP headers. `vite.config.ts` sets them for dev and preview. Any production host must
  send them too.
- `public/engines/` is generated and gitignored (GPLv3 Stockfish). `copy-engines.mjs` writes the license and
  `SOURCE.txt`.

**Board: `src/review/Board.tsx`.** An SVG board (800x800 viewBox). Pieces are the Fresca set by sadsnake1 (CC BY-NC-SA 4.0),
unmodified SVGs in `public/pieces/fresca/` with a `LICENSE.txt`, URLs from `review/pieces.ts`, drawn as `<image>` and precached by the service worker
(`svg` is in `globPatterns`). The app must stay non-commercial while it ships them, and Settings credits the author. Square,
arrow, mark, drawing and badge colours are tokens in `styles.css` (`--sq-*`, `--arrow-*`, `--mark-*`, `--brush-*`, `--cls-*`), the same in both themes;
never write them as hex elsewhere. `applyBoardLook` (`review/uiPrefs.ts`, called on start, on `saveUi` and when another tab changes it) puts the choices from Settings on `<html>`:
`data-board` (green, brown, blue, grey), `data-palette` (`safe` for colour-blind users) and `data-coords`. So every board follows, `.mini` and `bg-board-*` too, without
a redraw. `colourSafe.test.ts` simulates colour blindness on those tokens: re-run it when one changes.
A touch drag scrolls the page unless it starts on a piece that can move (a non-passive `touchstart` decides).

**Review: `src/review/`.** `views/Review.tsx` is one route with two screens. The summary (`ui/SummaryPanel.tsx`, or
`ui/SetupPanel.tsx` for an unreviewed game) comes first; `?view=moves` is the moves screen, and `?ply=N` opens it at a
position (the page keeps `ply` in the address up to date with `history.replaceState`, past the router, so stepping adds no
history entries and no renders). Stepping, playing a move or clicking a count on the summary opens the moves (`select` → `openMoves`). The moves
screen is the board with `ui/BoardControls.tsx` under it (stepping, options, **Learn from your mistakes**, **Key
moments**) and one panel beside it: `RetryPanel` or `MoveCard` (only while its button is on), the move list, then the
tabs Evaluation, Move times, Explorer (with `TablebasePanel`) and Share. There is no engine panel: the live engine only
draws arrows and feeds the eval bar (toggles in the board options, `L` / `X`). The layout is utilities with the
`review-wide` / `review-stacked` variants from `index.css`; the board is sized by `100dvh` minus `--chrome`, everything else in
its column (it is larger below 1080px, where the page stacks or has a top bar), so re-measure it when the top bar, player bars or
controls change height. `useWide.ts` is `review-wide` in JS (the wheel steps through moves only there). When stacked, `RetryBar`
replaces the stepping row during retry. `gameInfo.ts` words the title and the "Rapid 10+0, date, site" line. The flow:
1. A review is always a run of `bulkReview()`, a single game too (`enqueue([id], { front: true })`), so leaving the page
   never loses it. It runs an engine eval for each position (MultiPV, with PVs capped at `MAX_PV`), split between a pool of
   engines. `GameWork` hands out runs of neighbouring positions (`chunkSize`: 10, smaller near the end), and each run
   starts with `ucinewgame`. (`analyzeGame` does one game with the same pieces; only tests use it.)
2. The result is stored as a `StoredReview` in `db.reviews`.
3. `buildReview(game, plies, method)` derives the rest from it with one of the review methods (below): per-move
   classification, accuracy, phases and their accuracy, and ACPL. `SummaryPanel` adds the estimated rating (`rating.ts`,
   per method; none for lichess) and `MoveCard` the explanations (`explain.ts`: worded
   for the user's colour, `you`; "hangs" only when the exchange on that square wins the whole piece; losses are named from
   the line's captures, `describeLoss`).

**Review methods: `src/review/methods/`.** One stored analysis (MultiPV 3) is scored by any of three methods
(`ReviewMethod`, `REVIEW_METHODS`, `METHOD_INFO`, `SCORERS` in `index.ts`). Each is a `ReviewScorer` (`types.ts`):
`judge(move, prev)` gives a move's class, loss and accuracy; `summarize` gives side accuracies, phases, phase accuracy
and ACPL.
- `lichess` (the default, `DEFAULT_REVIEW_METHOD`): `lichess.ts` is a pure port of lila/scalachess (win%, move accuracy,
  windowed volatility-weighted + harmonic game accuracy, `Advice` judgements and mate advice, ACPL, `Divider` phases).
  `methods.test.ts` checks it against lichess's own numbers on real games; it matched 399 of 400 sides exactly on
  lichess's evals, so differences come from the engine, not the formula. Keep it a faithful port: change it only to
  follow lichess. It judges only inaccuracy / mistake / blunder; other moves get `Cls` `'none'` (no badge, no dot).
  Its accuracy shows as an integer (`formatAccuracy`).
- `chesscom` (`chesscom.ts`): classes on Chess.com's expected-points scale with its published bands, the curve's slope
  scaled by the mover's rating (`epSlope`; `MoveInput.rating` is `chesscomRating`: the game's `whiteElo` / `blackElo`
  for Chess.com games only, other sites' pools don't fit the curve, so pass the whole game to `buildReview`). It reads
  the opponent's previous move for Miss, so the analysis board passes it to `reviewMove` too. `CHESSCOM_RULES` holds the book (a named move that loses over `namedBookLoss` is judged like any other), Brilliant (`offer.ts`: material left for the taking), Great,
  Miss and Blunder-needs-material limits, fitted to Chess.com's own labels; `CHESSCOM_FIT` holds the accuracy, fitted to
  Chess.com's own accuracies. The comments there give the data and error: re-fit rather than hand-tune.
  `classifyChesscom` takes a rules object so a fit can try others.
- `custom` (`custom.ts`, "Original"): the app's first method (`classify.ts`, `accuracy.ts`), unchanged so old reviews read
  the same.
The engine analysis does not depend on the method, so a review is never "of" a method and the user never picks one to
start a review. Every review is scored by all three: `makeStoredReview` saves `StoredReview.scores` (both sides'
accuracy per method, from `reviewScores`, which replays the game once) and `scored: SCORES_VERSION`, and they sync
with the review. The review page's summary has a `MethodPicker` (compact) that switches the tab it is shown with (view
only, writes nothing), opening at the default from `review-prefs`. That default (Settings, `MethodSetting.tsx`) also
picks the accuracy the Games list and the Dashboard show and how puzzles from games (`fromGames.ts`; the worker gets it
in the `mine` request), the analysis board and the opening trainer (`judgeTree`) judge; nothing is ever converted from one method to another.
Reviews saved before scores (one `accuracy`, by `method`, absent meaning `custom`) are read through `savedAccuracy`
and filled in by `fillScores` (`scoresFill.ts`): `startScoresFill` (`scoresFillClient.ts`, started from `main.tsx`) runs `scores.worker.ts` on start and 10 s after
reviews change, which scores the reviews the `scored` index lacks, in small transactions that skip any review changed
meanwhile or whose game isn't stored yet, and keeps `createdAt` (every device derives the same numbers, so nothing is
uploaded again). `myPuzzles.ts` rebuilds when the default method has changed since its last load.

Raw plies are cached and everything else is recomputed from them when a review is opened. The one exception is
`StoredReview.scores`, computed when the review is saved and only read after that (the Games list shows the default
method's; never recompute it for display). If a method's game accuracy ever changes, bump `SCORES_VERSION` in
`review/types.ts`: the filler then scores every review again in the background, from the stored analysis. Bump `REVIEW_VERSION` in `review/types.ts` only when the stored analysis shape or content changes. Older
reviews are flagged as outdated, not discarded, and bulk review re-runs them.

Other review modules:
- `tree.ts` is the analysis-board move tree. Game moves have ids `m<ply>` (root `m0`, `game: true`). User variations
  get generated ids, and `children[0]` is the main line. User trees, comments and drawn shapes persist in
  `db.annotations`.
- `annotations.ts` (pure, `NotesSaver`) + `useNotes.ts` load and save those notes. Nothing is written or deleted until the
  notes really differ from the stored ones (`noteChange`): a save on open would give an old copy a new date and win the
  sync. Edits wait 500 ms, comments don't, and leaving flushes (unmount, `beforeunload`, hidden). `Review` is keyed by the
  game id, so no state carries over between games. A game without a saved row shows the notes its own PGN came with
  (`pgnNotes`), and writes them only with the first edit; once they are all removed an empty row is kept (`fromPgn`), so they don't come back.
- `pgnImport.ts` (pure, tested) is the PGN reader: `readPgn` gives a move tree with variations, comments and `[%cal]` / `[%csl]` drawings,
  `readPaste` takes a FEN or the first game of a PGN, `pgnNotes` puts a stored game's notes on its own moves (a quick test skips PGNs with
  only clocks). Start positions go through `checkSetup`. Glyphs, evals and engine verdicts ("Mistake. Nf3 was best.") are dropped. A bad move
  ends its variation, but makes the main line an error. A left click on `Board` never removes drawings.
- `bulkReview.ts` is a singleton runner outside React, so a run survives in-app navigation. It analyses a queue of
  games with a pool of engines. An idle engine takes positions from a game already started before opening the next one,
  so no long game runs alone at the end. Progress and time left (`bulkTimeLeft`) count positions, not games. It is started from `BulkReviewDialog.tsx` (Games page selection;
  it takes ids and counts from the facts, never full games, and warns when the reviews may not fit in browser
  storage), and its progress, time left and a "Resume · N left" button show in `ui/BulkReviewStatus.tsx` in the sidebar (`compact` in the
  top bar at 960px and below).
  `enqueue` asks `deps.upToDate(ids)` (facts' `reviewed` flag minus the `version` index) once instead of reading each
  review. The queue is taken in place (never copy a 50k-id array per game) and is saved to `settings` key `bulkQueue`
  at most every 15 s with its engine, depth and `rerun`, so an interrupted run can be resumed after a reload. Pause keeps
  the queue, Discard drops it; a new run started over a paused one keeps that one as `parked`. A full disk
  (`db/storageFull.ts`) or an engine that won't start pauses the run instead of failing game after game. One tab runs at a
  time: it holds the Web Lock `chess-stats:bulk-review`, and the others show "Review running in another tab" (`useBulkElsewhere`).
- `wakeLock.ts` keeps the screen on while a bulk review runs (re-requested when the tab becomes visible again).
- `useLiveEngine.ts` drives the live engine (arrows). It also feeds the eval bar: when the bar is on and the
  position has no stored review eval (a user variation, or an unreviewed game), `Review.tsx` runs it quietly even if
  the live engine is off. In user variations it also runs for the best-move arrow (`ui.arrows`), with 2 lines, because
  telling an only move from a best move needs the second one. These quiet searches stop at `QUIET_LIMIT` (depth 24 or
  10 s); one turned on by hand runs on. Both rest while the tab is hidden. A crashed engine is replaced and the search
  goes on (twice a minute at most), and lines already found stay until the new search is as deep (`atLeastAsDeep`).
- `keys.ts` `keyIsTaken`: Alt combinations are the browser's, and keys inside a dialog are the dialog's. Space presses a control focused with the keyboard, but stays a board key after a mouse click.
- `arrows.ts` is the only place that decides engine arrow colours (`ARROW`, also used by the puzzle `Trainer`; `MARK` is for marked squares): in the standard palette green
  best move, blue only good move (`isOnlyGoodMove` in `classify.ts`, shared with the Original method's Great badge; Chess.com style has its own rule) or only legal move,
  grey alternatives within 10 win% (thinner when worse, as on lichess), red threats; `ARROW.book` is not the engine's but the trainer's next book move. The live engine's on/off and threat switches are `liveSwitch.ts`: switching it off ends the threats. An arrow on a game move is the
  move that was missed; in a variation it is the move to play next.
- `explorer.ts` is the lichess explorer/tablebase client; "My games" asks the position index (below).
  `explorerGroups.ts` holds the rating bands and speeds the Lichess source counts (`ratingBands`: `near` is the band of `ownRating`
  with its neighbours, higher for a Chess.com rating because Lichess's run higher; 1200-1800 without a rating).
- `explain.ts` + `motifs.ts`: `explainReasons` gives each explanation with a `kind` (`ReasonKind`) and a `role` (allowed / missed /
  done), so they can be counted; `explainMove` is just their texts. `motifs.ts` finds forks, pins, discovered attacks, trapped pieces,
  back-rank mates and threats. A reason is given only when the stored line plays it out (the piece really falls in it): no guesses.
- Left the book: `openings/bookExit.ts` (pure, tested) finds the first move no named line has, over every course and move order, with the
  book's moves and a known pitfall. `useBookExit.ts` loads the opening data after the page is up (never import it statically
  here); `ui/BookNote.tsx` shows it on the summary and, through `MoveList`'s `aside`, under the move (hidden during retry).
- Next game: `gamesTrail.ts` (in `src/`). `nextToReview` is the newest other game of the To review queue (**Next game to review** on the
  summary, at the last move and on `RetryDone`); `stepsAround` gives the neighbours in the Games list last opened (`lastGamesList`), kept as
  it was then, so a game reviewed since keeps its place (`ui/ListSteps.tsx`; nothing after a reload).
- `retry.ts` drives "Learn from your mistakes": `nextResult` (solved, also after a wrong try; helped once the solution
  was shown; skipped only when moving forward) and `retryTally` for the result card (`RetryDone`). A move the engine could not
  check is `unknown`, never wrong. `clocks.ts` parses `%clk`. `pgnExport.ts` writes annotated PGN, drawings included
  (`%csl` / `%cal`).
- `moves.ts` `endedWhiteWin` (mate, stalemate, too few pieces) and `endedByRule` / `withDrawnEnd` (a game that ended by
  repetition or the fifty-move rule, which the position doesn't show) say how a game ended. Never send the engine a
  finished position: it gives no line. The eval bar shows `#` or `½` there.
- `captured.ts` counts captured pieces (a piece beyond the starting set is a promoted pawn, not a taken one).
  `lines.ts` formats PVs.
- `ui/MoveList.tsx` shows the engine's better line (10 plies) under each `ERROR_CLS` move, computed from the stored
  `bestPv`, never saved. Clicking into it stores it as a variation; `lineInTree` then tells whether the tree holds just
  that line, so it isn't drawn twice. The lines are hidden during retry (they would give the answer away), and so
  are your variations from the position being retried until it is solved or shown (`hidden`). Rows are memoised blocks
  (`BlockView`): keep the props passed to it stable, or every step redraws the list. The bar under the list comments on,
  promotes or deletes the current move.
- `ui/TypedMove.tsx` (+ pure `speech.ts`) is on every board you can move on (review, retry, analysis, course, practice, puzzles): it reads out the last
  move and the side to move, and has a field to type a move, visible only while focused (Tab or `M`). Give a new board one.
- `ui/` holds the review sub-panels. `StepControls.tsx` is the stepping row under the board, shared with the puzzle `Trainer`. `EvalBar.tsx` holds its last value while the engine starts on a new position.
  Move sounds are synthesized with WebAudio (`ui/useSounds.ts`), so there are no audio files.
- Analysis code depends on the `Analyser` interface, so tests use a fake engine instead of Stockfish.

**Opening trainer: `views/OpeningTrainer.tsx` (`/openings/learn`) + `views/OpeningCourse.tsx` (`/openings/learn/:slug`).**
Every opening family, not only the user's, from `src/openings/lines.json`: all named lines of the CC0
lichess-org/chess-openings dataset as `[eco, name, SAN moves]`, written by `npm run openings` next to `openings.json` and
loaded as a separate chunk (`loadCourses`, `openings/useCourses.ts`). `openings/courses.ts` is pure and tested: courses
per family (`courseFamily` joins the dataset's "X, with Y" families to X, so a game's `familyOf` finds its course),
`sideOf` (the side that chooses it, from the name first), `buildBook` (the lines as a move tree, children ordered by
popularity among club players, a common mistake last, then by how many named lines follow them, replayed per course on open, never all at once), `mainLine` (a prefix then the first child
everywhere), `bookLine` (the line a course opens on and drills: it always goes through `course.root`, the opening's own moves,
because the most popular move from move 1 can lead into a transposition; `ROOTS` lists the few openings whose shortest
line is a poor start), `courseHref` (an opening name of a game to its course; use it for every link from the user's games), `bookPlaces` / `bookMoves` (every place of a position in the book, by EPD, so a transposition finds all its moves; the user's own path first). The course page loads `?m=` (SAN joined
by `_`) extended along the main line as locked `game` nodes, with a line's name as the node's comment where it starts, and
opens at `?ply=`. `&as=white|black` is the side to study it from when it isn't the course's own: links from the user's games and the trainer list set it to the side they mostly had (`mostlyAs`, `openings/playedSide.ts`). In the book the arrow is the next book move; the engine's arrows are for positions out of book, or when the live engine is on. The page stays mounted when the line changes: `openings/courseTree.ts` (pure, tested) puts the new line into the tree and keeps
the user's variations for the page view. A line the user learns stops before a common mistake of their own side. The trainer's search is
`openings/search.ts` (accents and punctuation folded; every word must match the name, ECO code or moves), kept in `?q=`. `useCourses` returns
`{courses, failed, retry}`; show `CoursesFailed` when it failed. Moving a piece adds a variation, judged by the engine. The panel tabs are Book (continuations here,
picking one not in the tree navigates to that line), Variations (`VariationsPanel.tsx` + pure `variations.ts`: each named line folded inside the last one before it, with the moves that differ), Pitfalls (below, plus the lines named
"Trap"/"Mate"/"Shilling") and Explorer. **Tactics** links to `/puzzles/train/opening:<tag>,<tag>` with every tag of the course the puzzle meta has (`puzzleTags`: the family, its "with ..." set-ups and a few aliases). Studying stores
nothing; practice does.
- **Practice** (`?practice=1`, `openings/Practice.tsx` + pure `openings/drill.ts`): the user plays one side of the line
  (`m` extended to the end of the book; with `&side=`, as `drillHref` links a card, exactly `m`, so a card is found again when the book grows) from the start, the app replies after `REPLY_MS`; a wrong move is flashed and
  taken back, counted once per move (`tryMove`, `showMove`), and after two the piece to move is marked. The study screen
  never shows the hidden line here: no move list, eval bar or engine. It starts on the side the line was last
  practised from (or `&side=`), else `&as=` or the course's; a side with no moves in the line can't be picked; for a trap that is the side that springs it (`trapSide`), and the panel warns when the
  chosen side is the one that goes wrong. A side with no card yet first plays the line through with the moves shown (`guided`, never
  graded). Another book move is taken back without counting, and Restart keeps the mistakes. A finished run grades the line by the share of moves missed (`gradeOf`; a run with mistakes never lengthens the interval) and
  `schedule`s it: only a new or due line moves on (at most 90 days, due from the start of the local day); an early run leaves the date alone unless it failed. The card is a light SM-2 one (`OpeningDrill` in table `openingDrills`, schema v16, id `drillId` = `slug|side|sans`, one card per side; `openings/drillCard.ts`),
  synced (kind `openingDrill`, newest `updatedAt` wins) and backed up. Practised lines are listed on the trainer page (`MyLines.tsx`: next review, streak, Reset, Remove, both with an Undo; `drillStore.ts`), the due ones on Overview (`ui/ThisWeekCard.tsx`, with the due puzzles and the losses to review) and as a
  count on the sidebar item and the course header (`useDueDrills`; `drillHref` opens one in practice).
  Ids had no side before schema v18, which moved the rows. Older apps still sync `slug|sans` keys: the adapter's `isOldKey` / `putOld` folds
  them into the side's card (`foldOldCard`) and never stores the old key; only removing a line (`removeLine`) deletes it too. Backups with old ids go through `withSideId`.
- **Pitfalls and popularity**: `openings/opening-data.json` (generated and committed, loaded with the lines by
  `loadCourses`, read through `openingData()`), by EPD: the share of each book move and the popular mistakes. The rules
  are in `openings/pitfalls.ts` (pure, tested), shared with `scripts/build-opening-data.ts`: a move with at least 5% and
  100 of the 1200-1800 games at the position that `lichessJudgement` calls a mistake or a blunder at 2M nodes. The
  script reads the token from `LICHESS_TOKEN` or `.cache/lichess-token.txt` (never commit or print it), asks the
  explorer one position at a time and caches everything in `.cache/opening-data/`, so it resumes. No masters data: its
  reuse terms are unclear. UI: `openings/PitfallsPanel.tsx`; `?pit=<SAN>` opens the mistake with its refutation;
  `MoveList` `marks` draws the warning signs. Practice never shows them.
- **Repertoire** (`views/Repertoire.tsx`, `/openings/repertoire?side=`; pure and tested `openings/repertoire.ts`): one chosen move per position (EPD) and side, table
  `repertoire` (schema v21, id `side|epd`, synced as `repertoire`, newest `updatedAt` wins, backed up). Only the rows are stored: `repertoireReport` walks
  them level by level from the start position (transpositions joined) and gives the lines, the gaps (replies reached in 2% of club games by
  `opening-data.json`, or met often in the user's games) and the departures (where the games play another move). A row that is no longer
  reached stays and isn't counted. Lines are worked out without the games, so their review cards stay the same. `movesFromGames` is **Fill from my games**: the most
  played move, never a pitfall, never over a chosen one. All writes go through `repertoireStore.ts`, which gives each its undo.
  `RepertoireBar.tsx` (course and analysis board; side = the one at the bottom) adds or removes the moves up to the position (`barState`). A line is practised as an ordinary
  `openingDrills` card (`repertoireLines.ts` finds its course); `&rep=1` makes Practice lead on to the next line and back to the repertoire.
- Longer lines, practising all lines and personal tie-ins are in `future-enhancements.md`.

**Position index: `src/positions/`.** Which of the user's games reached a position, by any move order. Table `positions` (schema v21) is
derived and local only: the first `INDEX_PLIES` (30) positions of every game as 32-bit Zobrist keys, in blocks of 512 games
(`positionIndex.ts`; about 130 bytes per game, 13 MB for 100k, filled in some 12 s and scanned in 20 ms). A block is never changed but replaced under a new id, so
the set of ids tells what is new (`indexStamp`). `startPositionIndex` (from `main.tsx`) lets `positions.worker.ts` compare it with the games
on start and 4 s after `games` changes, so no write needs a hook. Change what is stored: bump `INDEX_VERSION`. `sanBoard.ts` plays SAN moves far
faster than chess.js (no legality check beyond what the SAN needs); `EVERY=1 npx vitest run src/positions` compares the two on every demo game.
Ask through `client.ts`: `exploreMine` (the explorer; past ply 30 only games with the same moves are found), `gamesWithPosition` (the
`pos` filter) and `bookLeaves` with `bookStats` (where games leave the opening book; `LeftBook.tsx` in the Openings details). The page sends the book to the worker (`Book`): a worker that imports `lines.json` would ship it twice.

**Shared tree board: `review/useTreeBoard.ts` + `review/ui/TreeBoard.tsx`.** The analysis board and the opening trainer
share one hook (position evals, judged moves, live engine, arrows, autoplay, move sounds, keyboard) and its components
(`TreeBoard` the board card's content, `TreeMoves` the move list with variation editing, `TreeEvalBar`); the grid classes
are in `ui/treeLayout.ts`. Change behaviour there, not in one page.

**Playing against the engine: `src/play/` (`/play`, `/endgames`).** A position played out against Stockfish, from the review
(swords button, moves screen), the analysis board (**Play**), thrown games (Insights) and the Endgames page.
- `play.ts` is pure and tested: the state (`PlayState`: start FEN, side, goal, moves), how a game ends (`endOf`, with the third repetition,
  fifty moves counted from the FEN, and a draw goal held for `HOLD_MOVES` unless the engine is winning), take back, and the addresses
  (`playHref`, `playGameHref`, `playDrillHref`). A FEN from an address goes through `playableFen` (`checkSetup`) before the engine sees it.
- `useOpponent.ts` owns the one engine: always Lite, started for its first move, terminated with the page, idle while the tab is hidden.
  Strength is `UCI_LimitStrength` + `UCI_Elo` (`AnalyseOptions.elo`; the build takes 1320 to 3190, on Stockfish's own scale: never call
  it a site rating). `AnalyseOptions.moves` sends the moves played, so it knows about repetitions.
- `endgames.ts` is the hand-written list of basic endgames, always against full strength. Check a new one as its comment says.
  Each has a played-out line in `solutions.json` (generated and committed; `npm run endgame-solutions`, `--only <id>`:
  the tablebase for wins with up to 5 pieces, else the Full engine of `node_modules` against itself), which **Show how it's done**
  steps through with the written plan (`SolutionView.tsx`); the game on the board waits. A test checks every line.
  `spoiled.ts` lists the user's own: `ReviewFact.wSpoil` / `bSpoil` (`spoilFacts`, the endgame move that let a win or a level game slip).
- `store.ts`: strength and endgame results in `localStorage` `play`, the game on the board in `sessionStorage` `play-game` (a reload keeps
  it; its key holds the side and the goal). The results are in the backup (`backupPrefs.ts` joins them) but not synced. **Analyse** opens the game with `analysisLineHref` (`&line=`, UCI moves).

**Analysis board: `views/Analysis.tsx` (`/analysis`).** A free board with the review page's board, controls and move list,
but no game. Two engines run: `useLiveEngine` searches the position on the board (eval bar, arrows),
and `usePositionEvals` evaluates every position of the tree once at the review depth (`PositionQueue` in `analysis.ts`,
current position first; results are kept in memory only). `judgeTree` turns those into a `MoveReview` per node with
`reviewMove` from `buildReview.ts`, so a move is judged exactly as in a game review. The tree has no `game` nodes except
the root. New, Play from here and deleting moves keep the analysis as it was (page state only) and offer it back for 10 s
with `ui/UndoBar.tsx`; an undo that would drop moves made since (`addedSince`) can itself be undone. Passing `analysis` to `MoveList` makes the first-child chain the main line, shows scores in variations, and lets
any move be promoted or deleted. `stepTo` (`tree.ts`), `keyIsTaken` (`keys.ts`) and `ui/Captured.tsx` are shared with `Review.tsx`.
The **Explorer** tab under the moves has the tablebase and the explorer ("My games" works from any start position, by position).
**PGN / FEN** (`ui/PgnPanel.tsx`) opens pasted text (`readPaste`) and gives the analysis back (`analysisPgn`; `SavedAnalysis.tags` keeps a pasted game's tags).
`/analysis?fen=` (`analysisHref` in `analysisLink.ts`, "Open in analysis board" on the review's Share tab, finished puzzles and the opening course) is read once
and dropped from the address: `openPosition` steps to the position when the analysis has it, else starts a new one.
**Saved** (`ui/SavedPanel.tsx`, `savedAnalyses.ts`, table `analyses`, schema v21, synced as `analysis`, backed up): analyses the user named, and up to `MAX_AUTO` (5) `auto` ones set aside
when a link, New, a paste or a new position takes the place of an unsaved one with moves (`leave` in the page; its Undo deletes the copy). While `SavedAnalysis.saved` is set, `useSavedAnalysis` writes
every change to the row and takes over a newer row from another tab or device (`meet`), with an Undo when moves would be lost; a deleted row leaves the board unsaved.
**Save as game** (`saveGame.ts` + `ui/SaveGameDialog.tsx`) asks for players, result, date and time control and sends `analysisPgn` through `runImport`; the user's name is
added to the usernames when it is new. Only from the normal starting position.
**Set up** swaps the board for `ui/BoardEditor.tsx` (pieces dragged with window pointer listeners and a portalled ghost, over
a display-only `Board`) and the moves for `ui/PositionPanel.tsx`; both edit a `Setup` from `setup.ts`, kept over a reload (`saveSetup`), with an Undo for each change. The live engine runs
on it whenever `checkSetup` accepts it: never send the engine an unchecked position, Stockfish can crash on impossible ones.
A tree may start from any FEN: the root's `ply` is then odd when Black is to move, so colour and move number always come from
`ply`, never from a list index.

**Puzzles: `src/puzzles/`.** A lichess-style trainer over the CC0 lichess puzzle database (all ~6.2M puzzles).
- `scripts/build-puzzles.ts` streams the `.zst` dump into `public/puzzles/` (generated, gitignored). It writes gzip TSV
  shards per 50-point rating band (`BAND`), each chunk holding at most 20k shuffled puzzles. It also writes
  `meta.json`, with the theme/opening dictionaries and per-shard counts. The row format is shared with the app in
  `codec.ts`. The script is not run by dev or build. When `meta.json` can't be had, `metaProblem()` (`source.ts`) says why and `NotInstalled` shows it: `missing`
  (no database there; the build command only in development) or `unreachable` (with **Try again**, `retryMeta`).
- `source.ts` fetches shards (`DecompressionStream`, an LRU of 4 unpacked files, 2 on phones, plus Cache Storage `puzzles-v1`). The base URL is
  `VITE_PUZZLES_BASE`, defaulting to `<BASE_URL>puzzles/`. `meta.json` is cached with
  them and used only when the network fails; the worker then picks from the shards already on the device (`savedFiles`). Shards are fetched and cached as `<file>?v=<builtAt>`; a newly fetched `meta.json`
  deletes the files of older builds, and Settings has **Clear downloaded puzzles** (`clearPuzzleCache`). A cross-origin host must send CORS and
  `Cross-Origin-Resource-Policy` headers, because the app runs with COEP `require-corp`.
- `picker.ts` picks shards near the target rating, weighted by the angle's counts (`mix`, a theme key, or
  `opening:<family>`), those already on the device first (`preferOnDevice`: a file is ~1.2 MB and holds up to 20k puzzles, so training
  downloads a new one only when the rating has moved away, the ones here are used up, or 1 time in 20 for variety; runs
  pass `sparing` and never do for variety). It then picks an unseen puzzle near the target. A selection of at most `SMALL` (500) puzzles
  goes through all its files. Rated training passes `settled`: puzzles with an uncertain rating or bad votes come only when
  nothing else is left. When everything here was played, the trainer offers the missed ones again, unrated (`solvedIds`).
- `solve.ts` is the solve state machine. `moves[0]` is the opponent's setup move, and any checkmate is accepted. It keeps the
  first mistake (`wrong`), which **Explore my move** opens as a branch with the engine on, and `other`, a solution that isn't the line's.
- Own-game puzzles take good moves too: `judged` (from the stored lines, by `judgeByWin`) lists the good and bad first moves, and the engine is
  asked about any other move (`judge.ts` `askEngine`, through `solver.play(uci, probe)`). A good move ends the puzzle as solved, with
  "Good, but X was stronger". No answer from the engine (`unknown`) never counts as a miss. Database puzzles have one answer.
- **Review** (`/puzzles/review`, `views/PuzzleReview.tsx`; `?go=1` is the session, a `Trainer` `queue` with mode `review`): every puzzle that is
  missed or needs a hint, in any mode, gets a card (`PuzzleCard` in table `puzzleCards`, schema v20, `cards.ts`) with the puzzle saved on it.
  `updateCard` runs in the transaction that stores the attempt (`addSolve`, `saveRun`), so any later try moves the card too, on the opening
  trainer's schedule (`reviewCard` in `openings/drill.ts`). New cards come back tomorrow at the earliest, at most `PER_DAY` (10) added to a day.
  After waits of about 1, 3, 8 and 21 days it is `off: 'known'`; **Don't repeat** makes it `off: 'stopped'` (a flag and a far `due`,
  not a delete, so the puzzle isn't offered again). Misses from before cards (`oldMisses`) are only offered: `addOldMisses` takes the newest 100, 5 a day,
  and their puzzle is looked up when its turn comes. When it can't be found (`cardGone`) the card stops, except for a game that isn't reviewed
  on this device: that card waits a week here only, its stamp unchanged so sync doesn't spread it. Due counts: `useCardCounts` (sidebar, `ui/PuzzlesDue.tsx`, This week).
- A run is saved after every puzzle (`RunView` `save` -> `toRun` -> `PuzzleStore.saveRun`: one `puzzleRuns` row per `mode` + `at`,
  the start time, written together with the attempt), so leaving or reloading loses nothing. Each save raises `rev`, which is the
  run's sync stamp. An untimed run that isn't over is `open` and keeps the puzzle on the board (`current`); the intro offers
  **Resume** (`resumeRun`), and starting a new run ends it. A run ends on its own page, `/puzzles/runs/<mode>-<start ms>` (`runPath`;
  never the row's id, which differs between devices), shown by `RunResult`; `?missed=1` plays its missed puzzles (`Trainer`'s `queue`).
- The run clock stands still while a puzzle loads (reducer events `wait` / `go`), and a run starts once the files for its first
  puzzles are on the device (`requestReady`).
- Attempts keep the puzzle's `moves`. Opening a puzzle by id (`findPuzzle`) goes through every shard of its own rating band, saved
  ones first, then a few nearby ones; only if that fails the line from the attempt is used (`puzzleFromAttempt`). Without a rating
  in the link it looks only at the files on the device, then uses the attempt's line; `everywhere`, which downloads the whole
  database, is only for **Search all puzzles**. Leaving the page aborts the search.
- The daily puzzle counts once: `dailyAttempt` finds today's first try (local day), the page opens with its result, and
  **Replay** records nothing. The sidebar ticks the page.
  An attempt carries its `day`, so yesterday's puzzle finished after midnight doesn't count for today.
- An attempt solved with a hint is `solved` and `hinted`: never a clean solve (rating, stats), "With hint" in History.
- `glicko.ts` is Glicko-2 for the user's puzzle rating, `rating.ts` what happens around it. Every rated solve goes through
  `addSolve` (`store.ts`), which stores the resulting `glicko` state, the puzzle's `puzzleRd` and the `weight` in the attempt. So attempts
  that two devices made while offline can be replayed in time order: `settleRating` (after a sync pulled attempts, the adapter's `settle`, and after a
  restore) rebuilds the rating with `mergedRating` from the last attempt whose count still fits, and leaves it alone while the attempts here are fewer than the rating counts. A motif, mate or special-move theme names the
  answer, so it moves the rating by half (`angleWeight`). One puzzle moves it 200 points at most (`MAX_STEP`; the certainty is cut by the same share). After 14 days without a rated puzzle the deviation grows (`afterBreak`). Before the first one
  the trainer offers to start near your game rating (`suggestedStart`).
- `run.ts` is the Storm/Streak/Rush reducer (Rush has 3 min,
  5 min and Survival); a run keeps `skipped` (not a mistake: `missedIn`) and, for a mistake, `miss` (position, right move, move played) for the results page. `daily.ts` holds the daily puzzle. `stats.ts` covers performance, theme strengths and
  weaknesses, and the rating series, from totals (`PuzzleTotals`) that can be added up. `days.ts` keeps them per local day in `puzzleDays`,
  derived and local only: a day is added up again when its stamp (count and sum of ids) no longer matches, so nothing has to update it. Pages
  read `usePuzzleDays`, one page of `useHistory` (indexes `[mode+at]`, `[vote+at]`; `vote: 1` means saved) or one day, never every attempt. `themes.ts` holds the theme groups and labels.
- `puzzle.worker.ts` does all the heavy work, called through `client.ts` (`requestPuzzle`, `requestDaily`,
  `requestById`, `requestReady`, `requestMine`, `requestOwn`). After 3 idle minutes it is told to free its memory, but it is not stopped: after
  a deploy its script may be gone. A worker that never started rejects with `WorkerMissing`, and the pages then offer **Reload**. Only chosen puzzles are posted back, never a shard (20k puzzles). Don't call
  `loadShard`, `pickPuzzle` or `puzzlesFromGame` from the page. `client.ts` runs two instances, so building `mine`
  never delays finding a puzzle.
- `fromGames.ts` turns reviewed mistakes into puzzles (`mine`, newest 300 reviewed games). It replays the game once and rules most moves
  out from the stored evals before working out legal moves; never call `buildReview` per game here (it froze the page for 15 s).
  A test keeps it equal to `buildReview`'s mistakes. `ownLine.ts` makes the line longer along the stored best line while the user's next move is clearly the
  only good one (mate, or taking what hangs), and tags simple motifs. `ownPuzzle` builds one puzzle from its id (`g-<game>-<ply>`), however old the game. The worker caches per game, so one new review costs one game.
  Puzzles are tagged with the game phase of the review (same method) and carry `from` (opponent, date, move played). `mine.ts`
  (pure) filters them and picks the next at random, not from the last 5 games. `myPuzzles.ts` `useMyPuzzles(on)` is the shared store (reloads coalesced to 3 s); pass `false` where they aren't shown.
- `Trainer` fetches the next puzzle while the current one is solved, and again if the rating moves over 100 from it.
  A wrong move flashes red, plays the sound and is taken back at once (`useSolver`'s `again`; the runs move on instead). A
  solved puzzle stays up (never auto-advances): the board then accepts any legal move (`doExplore`). A move off the
  line makes `explore` (`base` = line index it branches from, plus its moves); `line` is then the solution up to
  `base` plus those moves, so stepping, the engine and the move list work on it. Stepping back to any move and playing
  on branches from there; **Reset** drops the branch. Explore state is not kept in `Visit`. **View solution** keeps the board at the
  position to solve and draws the next move of the line as an arrow. `view` (null = follow the puzzle) is the move
  looked at; before the end it only reaches moves already played. Previous/Next puzzle walk `past`/`future`, lists of
  `Visit` snapshots for this page view only, so a puzzle reopens as it was left and is never recorded twice.
  Whether it is rated and the difficulty and colour it was picked with are fixed in the `Visit` when it appears: changing them
  swaps an untouched puzzle, otherwise the control says "Applies from the next puzzle". `stopwatch.ts` stands still while the tab is hidden.
  Shapes drawn on the board are kept per position until the puzzle changes. `?` lists the keys (`ui/keys.ts`).
  Keys besides stepping: `N` or `Enter` next puzzle (once solved), `H` hint; `M` types a move (`review/ui/TypedMove.tsx`).
- Theme results (`themeStats`) compare each solve with the Elo expectation of that puzzle, shifted by your overall difference. A theme is
  called weak or strong (`themeVerdict`) only from 10 puzzles, a 10-point gap and z 1.96. The dashboard counts rated training
  unless **All puzzles** is picked; puzzles from your own games and repeats in the Review have no fair rating and are left out of both figures.
- **Exercises** (a group in the sidebar; `/puzzles/more` redirects to the dashboard, where the offline download is,
  `puzzles/ui/OfflineCard.tsx`). A new exercise goes in that group of `ui/subPages.ts`.
  - **Guess the move** (`/puzzles/guess/:id`, `views/PuzzleGuess.tsx` + pure `guess.ts`): any reviewed game, also from a link on its
    review. `judgeGuess` uses the stored lines only, never the engine: a move that isn't among them is bad when even the last stored line
    is bad, else `unknown` and left out of the score. The book and moves with a single stored line are skipped.
  - **Find the blunder** (`/puzzles/spot`, `views/PuzzleSpot.tsx` + `spot.ts`): 5 to 8 half-moves of one of the newest 300 reviewed games
    with one blunder and no other mistake, found in the worker (`requestSpot`). Missing your own blunder puts its own-game puzzle on repeat.
  - **Puzzle sets** (`/puzzles/sets[/:id]`, `views/PuzzleSets.tsx` + pure `sets.ts`, table `puzzleSets`, schema v21): puzzles chosen once
    (`pickMany`) and stored whole, played in order in cycles (`Trainer` `queue`, mode `set`; a miss makes no card and no rating change). Synced as
    `puzzleSet` and backed up; of two copies the one that got further wins (`furtherSet`).
  - **Keep puzzles for offline use** (`offline.ts`): downloads the shards of the runs' ratings and of the training range (`offlineFiles`,
    about 18 MB) into `puzzles-v1`, started by the user after seeing the size; cancelling keeps the finished files.
- **Show an earlier position** (pref `behind`, `behind.ts`; training and My games): the board stays up to 4 half-moves back until the puzzle is
  over, and the moves since are only written. Moves are two picked squares (`Board` `onSquare`) or typed, checked against the real position; an impossible
  one is no miss. Database puzzles have nothing before the opponent's move, so they start one half-move back; own-game puzzles carry `before`.
  Puzzles picked with it on are unrated.
- `store.ts` `PuzzleStore` is the persistence seam the puzzle UI uses (Dexie now; meant to be swapped for an API
  backend later). Rating lives in `settings` under `puzzleRating`. `backup.ts` currently reads and writes
  the puzzle tables directly.
- Routes: `/puzzles` is the dashboard, `/puzzles/train[/:angle]` the trainer (`mine` is the user's own games) and
  `/puzzles/p/:id` one puzzle. The openings page lists the user's most played families first (`yourOpenings`).
- Views: `views/Puzzles.tsx` (train, single, daily, runs; every puzzle page is titled "Puzzles"; the sidebar switches between
  them), `PuzzleThemes.tsx` (themes, openings) and
  `PuzzleDashboard.tsx` (+ history). Shared UI is in `puzzles/ui/` (`Trainer`, `RunView`, `RunResult`, `layout.ts` the board page grid, with `PUZZLE_GRID_TITLED` for pages with a line of text above the board, hooks). Every puzzle
  load shows `Loading.tsx`: `LoadingBoard` (an empty pulsing board with a label, after 200 ms if a puzzle is already up;
  a "still downloading" label after 5 s), `SolveSkeleton`, and a **Try again** action on failure.

**Account sync: `src/sync/`.** Optional backup/sync of games, reviews, annotations, saved analyses, usernames, puzzle progress, opening practice and the repertoire.
- `api.ts` is the HTTP client (`API_BASE` from `VITE_API_BASE`; `.env.development` points at `http://localhost:8080`,
  `.env.production` at the live API). Its `SyncApi` interface is what the engine needs, so tests use an in-memory fake.
- `engine.ts` `runSync` pulls changes since a cursor, applies them, then pushes local changes. Change detection is a
  diff of each item's stamp against `db.syncMeta` (the last stamp both sides agreed on), so app code needs no write
  hooks: any write to a synced table (`WATCHED` in `scheduler.ts`) is picked up. The diff is limited to the `kinds` the scheduler saw written since
  the last successful run (everything after a reset or at start), so an idle run reads no game keys. Items are
  compressed and decompressed 16 at a time. A `syncMeta` key with no local row is pushed as a delete.
  The one row of `syncState` (its own table, schema v18: every sync writes it, so never in a watched table) holds
  `{userId, epoch, cursor, lastSyncedAt, known}`; a different user or a server epoch change clears `syncMeta` and merges.
  Signing out keeps both tables, so the same account carries on, deletions included. To delete data from this browser
  only, call `forgetSynced` for its kinds first, or the next sync deletes it everywhere. `known` lists the kinds and
  setting keys this app can store (`KNOWN` in `kinds.ts`): when it grows, the next run pulls everything once more. A
  pulled item whose stamp is already in `syncMeta` is skipped, so a pending local edit or delete survives that.
- `kinds.ts` has one adapter per kind (key, stamp, wire form, conflict rule). Games upload without `my*`/`importId`
  and are re-derived with local usernames on arrival. Puzzle attempts reference runs by `mode|at` on the wire, not by
  local auto-ids. `settle` of an adapter runs after a pull that brought its kind, before the push (the puzzle rating); `syncState.unsettled` remembers it when that pull is cut off. An attempt that arrives before its run keeps `runKey` until the run does.
  Runs are stamped with `rev`; `wireStamp` reads it from the content, because apps before 3.0.0 send every run back stamped `1`, and
  an older `rev` never replaces a newer one. Adding a synced table means adding an adapter and the kind in `KNOWN` here (order matters), the kind to
  `SyncKind` in `api.ts` and to `backend/src/Sync.php`, the table to `WATCHED` and `KIND_OF` in `scheduler.ts` (without them
  its writes never trigger a sync), and its label in `ui/syncText.ts` and `FirstSyncDialog.tsx`. Rows with an `id` and `updatedAt` where the newest wins need only `plainAdapter`.
- `codec.ts` gzip + base64 via `CompressionStream`. `scheduler.ts`: `createScheduler` (database, API, account store, clock, page events and lock are
  injected; `scheduler.test.ts` runs it with fakes) and the app's one instance, started from `main.tsx`. It syncs
  15 s after writes (`Dexie.on('storagemutated')`, which also records the dirty kinds), on start, every 5 min while visible, on `online`, and at once when
  the page is hidden with a change waiting or saves one because of that; again after a run that a write landed in. After a failure that may pass it
  retries in 15, 30 and 60 s; an unreachable server is state `offline`, not `error`. A Web Lock (`chess-stats:sync`) lets
  one tab sync at a time. It holds the account actions (sign in/out, wipe, delete): `signIn` stops at `status.merge`
  (`ui/MergeDialog.tsx`) when it would combine two libraries (`mergeQuestion`), `signOut` uploads first and returns how
  many changes it could not send. A 401 signs the browser out, keeps local data and leaves a `notice` until dismissed.
- UI: `ui/AccountCard.tsx` (Settings), `ui/SyncStatus.tsx` (sidebar foot, or the top bar at 960px and below; only when signed in, or as **Sync off** while there is a `notice`), the sidebar privacy card.
  Storage used and the per-account quota are never shown to users (the 413 message has no figure either).
- First download: before a browser's first completed sync for an account, the scheduler reads `/me` (counts and stored
  bytes). With at least `FIRST_SYNC_MIN_ITEMS` items it sets `status.firstSync`, which `ui/FirstSyncDialog.tsx` (mounted
  in `App.tsx`) shows: counts, download size, an up-front estimate and live progress. `eta.ts` holds the pure size/time
  maths; progress is by base64 chars pulled (`SyncProgress.chars`), not item count. Hiding the dialog turns the sync
  indicator (`SyncStatus`) into a percentage pill that reopens it.
- Deleted reviews and annotations stay on the server for 30 days: the row is a tombstone, but `data` and `size` stay until
  `tools/cleanup.php` (`Sync::clearDeleted`), and pulls never send them. The kept data counts towards the quota and is dropped when a push needs the
  room. `sync/deleted.ts` lists them by day and restores them on the server, then an ordinary sync brings them to every
  device (`ui/DeletedDialog.tsx`; only those whose game is here). `ui/SessionsDialog.tsx` lists the signed-in browsers and ends the
  others. Both rows in `AccountCard` read their counts from `/me`.
- `sync.test.ts` covers the protocol with `fake-indexeddb` and two `ChessDB` instances as two devices (`fakeServer.ts`).
- Never say "nothing is uploaded" where it depends on the account: check `useAccount()`.

**Diagnostics and library check** (Settings > App, `ui/DiagnosticsRows.tsx`). `diagnostics.ts` makes the text the user sees and copies: version, space,
row counts, whether an engine starts, sync state, last errors. No game data, names, email or tokens, and nothing is sent; keep it so when
adding a line. `db/libraryCheck.ts` (in `libraryCheck.worker.ts`) compares every game's `my*` fields and fact with what `deriveMine` and `toFact` give, and
the reviews' scores and review facts, and rewrites what differs. A new derived table that can go wrong belongs there too.

**Backend: `backend/`.** Plain PHP 8.1+ and MySQL for MilesWeb shared hosting (cPanel), no Composer. `public/index.php`
is the front controller and the only web-exposed folder; `src/` holds `Auth` (emailed 6-digit codes, hashed with
`app_secret`; random Bearer tokens stored as SHA-256), `Sync` (opaque gzip items per `(user, kind, key)` numbered by a
per-user `seq`; tombstones; `KEPT` kinds keep their data for 30 days after a delete; `epoch` bumps on a wipe, which also ends all the account's sessions), `Account` (`/me`, delete account), `Db`, `Mailer` (own SMTP client, PHP's
`mail()`, or the `log` driver writing `storage/mail.log` locally), `RateLimit`, `Http` (CORS allow-list and `Cross-Origin-Resource-Policy`, needed because
the app runs with COEP). `tools/cleanup.php` is the daily cron job (it also clears the kept data). Config is `backend/config/config.php` (gitignored; template `config.example.php`), schema in
`backend/database/schema.sql`. `backend/SETUP.md` is the step-by-step setup guide for XAMPP and MilesWeb; keep it in
step with config, endpoints and schema changes. `public/.htaccess` (frontend) sends COOP/COEP on Apache hosts.

**PWA: `vite.config.ts` + `src/pwa/`.** `vite-plugin-pwa` (generateSW) writes the manifest and a Workbox `sw.js`.
- The precache is the app shell plus the two Lite engines. `globIgnores` keeps out `puzzles/**` and the Full engine's
  wasm (not its small script, without which it would not start offline), which have their own Cache Storage caches (`puzzles-v1`, `stockfish-engines-v19`); Workbox never deletes those.
  New public files that must work offline need to match `globPatterns`.
- `navigateFallback` serves the cached `index.html` for route paths, not for paths with a file extension.
- `registerType: 'prompt'`: `pwa/pwa.ts` is a singleton started in `main.tsx` that tracks a waiting update, the
  `beforeinstallprompt` event, standalone mode and `navigator.storage.persisted()`. `ui/PwaPrompt.tsx` shows the
  reload prompt (never auto-reload: it would kill a bulk review); after **Later** (`later`) the update stays in `ui/InstallCard.tsx`, the Settings card; the
  sidebar shows **Install app** only when the browser offers a prompt. Persistent storage is requested on install or
  when running standalone, after an import that added games (`protectImportedData`; Firefox prompts, so there the import summary
  shows a button instead), and from the Settings and Overview cards, never on a plain page load (Firefox would prompt).
- The service worker is off in `npm run dev`; test PWA behaviour with `npm run build` + `npm run preview`
  ("chess-stats-preview" in launch.json).
- `theme-color` follows the theme: `index.html`'s inline script and `theme.ts` `applyTheme` both set it to hardcoded copies
  of `--bg` (also in the `<meta>` tag and the manifest in `vite.config.ts`): change them all when `--bg` changes.
- Icons are generated from `public/favicon.svg` (the 3x3 checker logo) and committed.

**Releases and deployment: `.github/workflows/` + `.claude/skills/release/`.**
- Version: the `VERSION` file at the root (`X.Y.Z` plus a newline) must equal `"version"` in `package.json` and
  `package-lock.json`; one version for app and API. Tags are `vX.Y.Z`. `vite.config.ts` inlines the one in `package.json` as `__APP_VERSION__` (declared in `src/env.d.ts`), shown at the foot of the sidebar.
  `CHANGELOG.md` has a `## X.Y.Z — YYYY-MM-DD` section per release; keep that heading shape, the workflow parses it.
- `/release X.Y.Z` (the skill) bumps with `npm version --no-git-tag-version` (and writes `VERSION`), writes the CHANGELOG section, runs
  tests, PHP lint and (if the local API is up) the smoke test, and builds a gitignored `releases/vX.Y.Z/` dry run. It
  never commits, tags or pushes. Its backend zip is built from `git ls-files`, so the local `config.php` and
  `mail.log` can never be included.
- `release.yml`: runs only on a push to `master` that changes `VERSION`, not on every push (or by hand, on `master`). It fails if `VERSION`
  differs from `package.json` / `package-lock.json`. If that version has no tag and has a CHANGELOG section, it builds
  the web zip and (if `backend/` changed since the last tag) the backend zip, and creates the GitHub Release. Without a
  section it only warns.
- `deploy.yml`: on pushes to `master`, uploads `dist/` (web paths changed) and/or `backend/` (backend paths
  changed) to the cPanel host over FTPS (`SamKirkland/FTP-Deploy-Action`, secrets `FTP_SERVER`, `FTP_WEB_*` and `FTP_API_*`:
  `USERNAME`, `PASSWORD`, `DIR`; the older shared `FTP_USERNAME` / `FTP_PASSWORD` still work). It never uploads or deletes `puzzles/**`, `config/config.php` or
  `storage/**`. A push that changes `backend/database/` stops the backend upload: import the migration SQL
  (`backend/database/migrate-X.Y.Z.sql`), then run Deploy by hand. When a run covers both parts, `web` waits for a
  successful `backend`.
- `.github/dependabot.yml`: monthly grouped updates (npm minor and patch, GitHub Actions). `stockfish` and TypeScript majors are left out on purpose.
- `check.yml`: on pull requests and pushes to other branches than `master`: format check, lint, build (with types), tests.
- `backend-test.yml` (reusable, called by `release.yml` and `deploy.yml`): PHP 8.1 lint plus `tools/smoke-test.php` and `tools/limits-test.php` against MySQL 8.
- New build inputs for the web app need adding to the `paths` lists in `deploy.yml`.

**Styling: Tailwind v4 + shadcn/ui.** What is left in the legacy `styles.css`: tables (incl. the phone card layout), the global `button`/`input`/`textarea` element rules (a few raw controls still rely on them), the eval bar and chart UI, pieces of the Overview and Openings pages (`.timeline`, `.eco`, `.wdlbar`, `.prog`, `.mini`, ...), `.setting` rows, `.bulkbar` and the `.ico` sizes. The review page is utilities. Move a piece to utilities when you touch it, and delete its rules. `src/index.css` is the entry stylesheet (imported by `main.tsx`).
- Font sizes are in `rem` (`text-*` or rem in `styles.css`), never px, so the browser's text size works; check a new row at 200% (`ButtonGroup` wraps by itself; on phones a `width < 20rem` block in `index.css` lets button text and tabs wrap).
- Tailwind sorts `sm:` and the other rem breakpoints after every px one, so `sm:grid-cols-3 min-[1400px]:grid-cols-6` never gets six columns: beside `sm:` write the wider breakpoint in rem (`min-[87.5rem]:`).
  Only the text drawn inside the SVG charts and boards keeps its size.
- `--field` (`border-input`) outlines text areas and checkboxes at 3:1. `Input` and `SelectTrigger` use the fainter `--line`
  (`border-border`), like cards and dividers. Keyboard focus is a solid 2px `ring-ring`.
- Layer order is `theme, base, legacy, components, utilities`. The old `styles.css` is imported into the `legacy` layer:
  above Tailwind's Preflight, below utilities, so a utility or a shadcn component always beats an old global rule
  (`button`, `input`, ...). A small "Preflight compat" block in `index.css` restores browser defaults the old sheet relied
  on; delete rules as the screens move over.
- As text, the result colours use darker shades in light mode (`--ok-text`, `--bad-text`, `--warn-text`): `text-ok`, `text-destructive` and `text-warn`
  pick them by themselves (`--text-color-*` in `index.css`). On a filled red use `text-destructive-foreground`, not `text-white`.
- The palette stays as CSS variables in `styles.css` (`:root` / `:root[data-theme='dark']`). `index.css` maps them to the
  shadcn token names with `@theme inline` (`bg-card`, `text-muted-foreground`, `border-border`, `ring-ring`, plus `ok`,
  `warn`, `draw`, `hero`, `plat-*`). Dark mode is the `data-theme` attribute (`@custom-variant dark`), not a class.
- New UI: Tailwind utilities and shadcn components from `src/components/ui/` (add with `npx shadcn@latest add <name>`;
  `components.json` is set up, alias `@/` = `src/`). Use `cn()` from `@/lib/utils`. Use the Tailwind scale and the semantic
  tokens, no arbitrary `text-[13px]` or hex colours. `Input` and `Textarea` are 16px below 640px (iPhones zoom in on less), so give a smaller size as `sm:text-xs`. Don't add new global classes to `styles.css`. `index.css` sets the default border colour to the theme line colour, so a bare `border` utility is fine. Prettier sorts classes
  (`prettier-plugin-tailwindcss`), but only under `src/components/**`: on the legacy views it trims the spaces inside
  template-literal class names (`' active'` -> `'active'`). Use `cn()` for conditional classes in new code.
  `src/components/ui/**` is exempt from the `only-export-components` lint rule.
- Page filters sit behind one **Filters** button (`ui/FiltersPopover.tsx`: popover, badge, removable chips, `FilterRow`): Games, Overview, Openings, Insights and the puzzle dashboard and history (the dashboard shows its period as the header `note` instead of chips). Searches, tabs and sorting stay in view. Put a new filter in the popover, not in the header row.
- Primitives in use: `Button` (variants `default`, `outline` = the plain button, `danger`, `link`, `ghost`; wrap a
  router `Link` with `asChild`), `Input`, `Textarea` and `Checkbox` (Radix, `checked` can be
  `'indeterminate'`). Legacy rules that target a button by context (`.setting button`) lose to
  the Button utilities, so size those with classes on the Button instead. Left raw on purpose: inline move, row and piece
  buttons styled with utilities (move lists, book rows, the piece trays), radios and file inputs.
- Layout: `Card` (`flush` for edge-to-edge tables) + `CardHeader`, `PageHeader` and `EmptyState` (`components/page-header.tsx`)
  build a page. `PageHeader` is one row per page (the board pages have their own header beside the board: review, analysis, opening course and practice, the last three with `TREE_HEADER` from `ui/treeLayout.ts`): `title`, the page's
  controls as `children`, a short `note`, and `end` (right-aligned action or count). Put filters there, never in a second row
  under it, and don't add a sentence that only describes the page. Its h1 is screen-reader-only at 960px and below (on the puzzle pages up to 1400px, `PUZZLE_HEADER`, so tabs and filters fit in one row). Muted text is `text-muted-foreground` with
  `text-sm` for explanatory sentences and `text-xs` for short meta lines; flex rows are `flex flex-wrap items-center gap-2.5`. Legacy rules still win nothing over a utility, so when a
  legacy class carries a size or gap the element needs (`.setting`), don't add a competing utility.
- Also in use: `ButtonGroup` + `ButtonGroupItem` (a joined row of choices; `active` marks the current one with `aria-pressed`, or `aria-current` when `asChild` wraps a `Link`, for a choice that is a link). Use it whenever exactly one option of a set is selected at a time (time control, colour); it is not for navigation between pages; `Chip` is for independent toggles and links that aren't a single-choice set, `Tabs` / `TabsList` / `TabsTrigger` / `TabsContent` (`ExplorerPanel` uses the strip alone, as a source picker) and `Badge` (variants
  `win`, `loss`, `draw`, `tag`). A legacy class that sets a background, border, shadow or padding on a `Card` (`hero`)
  loses to the Card's own utilities, so restate those as utilities on the Card.
- Dropdowns: use shadcn `Select` / `SelectTrigger` / `SelectValue` / `SelectContent` / `SelectItem` directly at the call site. Don't add wrapper components around it (no `ChipSelect`, `SimpleSelect`). Radix rejects `''` as an item value, so use a sentinel such as `'all'` for "no filter" and map it in `onValueChange`.
- Also: `Chip` (filter pills; `on` fills the active one and sets `aria-pressed`, `asChild` wraps a `Link`), `Tile` (icon square; sizes `md`/`lg`/`xl`, tones `muted`/`soft`/`solid`/`danger`/`ok`). Icon-only buttons are `Button size="icon"`.
- `DataTable` (`components/ui/data-table.tsx`, shadcn `Table` + TanStack Table v9 through its `legacy` v8-style `useLegacyTable`) renders the Games list: the caller passes one already-fetched page and its columns (`views/gamesColumns.tsx`), pagination and filtering stay in `gamesQuery.ts` (`manual*`), and row selection is controlled by the caller. Column `meta: { className, label }` goes on both header and body cells; cell functions are called, not mounted (`renderCell`), so they must not use hooks. The Games phone card is utilities only: the table keeps the legacy `cards` class (hides the header, turns rows into blocks), `rowClassName` sets the row's `max-sm:` grid, and each column's `meta.className` places its cell with `max-sm:col-start-*` / `row-start-*` (no `c-*` classes). On phones the review button is hidden and a link stretched over the row (`absolute inset-0`) opens the game; the checkbox cell sits above it (`z-10`).
- Loading: `Skeleton` (placeholder in the shape of the content) and `Spinner` (inside a busy, disabled button). Use `motion-safe:` on any looping animation; the reduced-motion rule in `styles.css` also stops transitions and the open/close animation of overlays (`data-slot` ending in `-overlay` or `-content`).
- Overlays: `Dialog` (Radix gives focus trap, Escape and outside click; `DialogContent` gives the focus back to what opened it) and `Popover`. Content is portalled to `body`, so legacy selectors scoped to a parent
  (`.parent .popup ...`) can't reach it: style it with classes on the content.
- Icons: `lucide-react`. `ui/Icon.tsx` maps the app's semantic icon names (`overview`, `chevron`, `cloud`, ... they are
  data in the nav, puzzle modes and sync kinds) to Lucide glyphs; add a new name there. The `.ico` classes in
  `styles.css` still size and stroke them until the call sites move to `size-*` utilities.

**Responsive layout: `src/styles.css` (legacy) and Tailwind.** Test every page at 375x710 (phone), 768 (tablet) and 1280+ (desktop).
- Breakpoints: 960 (sidebar becomes a drawer; `.hide-sm` columns hide), 1180 (two-column grids stack), 640 (phone). The puzzle
  boards have the panel beside them in landscape from 640 wide (sideways phones too) and from 1080, else below (`puzzle-wide` / `puzzle-stacked`). The review page, analysis board and opening course have their own: two columns at 860–960 and from 1080, stacked
  otherwise (`review-wide` / `review-stacked`), so the board never shrinks to make room for the panel. In a window at least 640 wide and under
  500 high (a phone on its side) they are always side by side (`review-short`, on top of `review-wide`): no top bar (App.tsx `boardPage`; the page's
  header shows `review/ui/ShortMenu.tsx`), the board as tall as the window (`--board`) and the controls in a column beside it (`SHORT_CONTROLS`), all in `ui/treeLayout.ts`.
- Wide tables become cards on phones with `<table className="cards">`: the header hides and each row is a grid.
  Place cells with `c-main` (title), `c-end` (top right), `c-meta` (muted line), `c-full`, `c-act` (full-width action),
  `c-stat` (labelled number, with `trio`); `data-label` adds a label. The Games table places its cells with utilities instead. Keep DOM order
  equal to the desktop column order and move cells with CSS only. Tables that fit at 375px stay plain `.tw` tables.
- Never add `container-type` to a wrapper that holds `position: fixed` UI (search results, modals, menus): it makes
  the wrapper their containing block.

**Sub-pages: `src/ui/subPages.ts`** lists the Insights tabs and the puzzle pages (in groups). The sidebar unfolds them under their
section (`ui/Sidebar.tsx`, in the drawer too; the current one is scrolled into view), and the small screens' top bar reads
"Puzzles / Storm" (`sectionPage`). Pages have no tab row of their own: a new sub-page goes in that list.

**Shell: `src/App.tsx`.** Holds the sidebar (`ui/Sidebar.tsx`; `MenuDrawer` there is the phone version, a Radix dialog: global search `ui/Search.tsx`, the nav: Overview, Games, Openings, Insights, To review; Train: Puzzles, Opening trainer, Endgames, Analysis board;
Data: Import, Settings, and **Install app** when offered; then import and bulk-review status, privacy card, theme toggle, sync status and version) and all routes. There is
**no top bar on desktop**: the page's own `PageHeader` row is the first thing in the content column. At 960px and below
the sidebar is a drawer and a slim bar shows the menu button, the page title, the status indicators and a search button.
`ui/useNarrow.ts` decides which place mounts Search and the indicators, so there is only ever one of each.
- Every page but Overview is its own chunk: `lazyPage(() => import(...))` (`ui/lazyPage.ts`). Moving to one keeps the old page up with a
  progress bar (`PageProgress`); a chunk that fails (usually after a deploy) gives a Reload card through `ErrorBoundary`. All chunks are
  precached. Don't import a page, or anything heavy, from what `main.tsx`, `App.tsx` or the Dashboard loads; check the `index-*.js` size in the build.
- `ui/scrollMemory.ts` owns the window scroll: a new page starts at the top, back/forward and reload return to where you were.
  Don't call `scrollTo` on navigation elsewhere. A `#id` in a link scrolls to that element.
- A new page takes the keyboard focus (`main`) and its name is announced. Say finished background work with `announce()` (`ui/announce.ts`), spoken by
  the one live region, `ui/Status.tsx`; don't add a `role="status"` element that appears together with its text.
- `main.tsx` renders `ui/StorageBlocked.tsx` instead of the app when the browser blocks storage (`storage.ts`); the supported browser versions are stated there and in `README.md`.
`ui/ErrorBoundary.tsx` wraps the routes (the navigation stays, and opening another page clears the error) and, in `main.tsx`, the whole
app. Its fallback offers Reload and Export backup and must not use the router or database hooks.
New pages need a route there and an entry in `ui/pageTitle.ts` (`TITLES`, or `PATTERNS` for a path with a parameter) for the slim bar and `document.title`;
`usePageTitle(...)` in a page names the tab after its content (the opponent, the opening). Compare paths through `cleanPath`. Unknown paths fall through
to `views/NotFound.tsx`. Routes are real paths, so navigate with `<Link>`/`useNavigate`, never `location.hash` or
`#/...` hrefs. `main.tsx` sets the router `basename` from `BASE_URL` and rewrites legacy `/#/...` URLs. Production hosts
need an SPA fallback to `index.html` and `no-cache` on `index.html`, `sw.js` and `manifest.webmanifest`;
`public/.htaccess` does both on Apache. `/puzzles` is also the folder of the puzzle files, so it has its own rule there
(Apache redirects it to `/puzzles/` first), and `main.tsx` drops a final slash from the start URL (`startUrl.ts`).
