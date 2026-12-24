# Changelog

All notable changes to Chess Stats, the web app and its optional sync API. Versions follow
[Semantic Versioning](https://semver.org/); one version covers both the app and the API. Each release has a
`## X.Y.Z — YYYY-MM-DD` section, written by the `/release` skill. Pushing a new version with its section to `master`
publishes it as a GitHub Release (`.github/workflows/release.yml`).

## Unreleased

## 3.1.0 — 2026-12-24

The basic endgames now show how it is done on the board, move by move.

### Added

- **Show how it's done** plays each of the 18 basic endgames out on the board, next to the written plan. Step through it
  with the buttons or the arrow keys, let it play by itself, or click any move. **Try it yourself** takes you back to
  your game as you left it. It works offline.

## 3.0.1 — 2026-12-24

Calmer pages: filters are behind one button, and the pages of Insights and Puzzles are in the sidebar.

### Changed

- The filters of Games, Overview, Openings, Insights and the puzzle dashboard and history are behind one **Filters**
  button. It shows how many are in use.
- The pages of Insights and Puzzles are listed in the sidebar under their section, in place of the row of buttons above
  each page. On a phone they are in the menu, and the top bar names the page you are on.
- The puzzle **More** page is gone. **Guess the move**, **Find the blunder** and **Puzzle sets** are in the sidebar, and
  **Keep puzzles for offline use** is at the bottom of the puzzle dashboard.
- Text fields and dropdowns have a lighter border.

## 3.0.0 — 2026-12-24

Train on your own mistakes, build a repertoire, play positions out against the engine, and trust the numbers more.

**Before you update.** The first start after the update prepares your library again and can show "Loading…" for some
seconds. Reviews are then scored again in the background, which can take up to an hour with thousands of reviews; you can
use the app meanwhile. Some figures will change, because they are now counted more fairly (see Changed). If you sync,
update the app on all your devices: each one downloads its cloud copy once more, and an older version does not know the new
kinds of data. New backup files (version 5) can't be restored by older versions; all older backups still restore here.

### Added

**Training**
- Puzzles you missed come back on a schedule, including the ones from your own games (**Puzzles → Review**).
- **Play** any position out against the engine at a strength you choose, from a review or the analysis board.
- **Endgames**: basic endgames to win or hold against full strength, and the ones you let slip in your own games.
- **Repertoire**: choose your moves for White and Black, fill them in from your games, practise them, and see the gaps and
  where your games leave them.
- **Guess the move** in any reviewed game, **Find the blunder**, and **Puzzle sets** that you repeat in cycles.
- **Show an earlier position** starts puzzles a few moves back. Puzzles can be kept on the device for offline use.
- **My lines** lists the openings you practise, to reset or remove. Due lines, due puzzles and losses to review are
  together on Overview.

**Games and import**
- **Get new games** updates all your accounts with one button. Checking when the app opens, and reviewing new games after
  a sync, are optional and off by default.
- Imports keep running while you use the app, show their progress and can be cancelled without losing what was saved.
- Delete some of your games, or undo a whole import, with an Undo. Export games as PGN, plain or annotated.
- Filter Games by colour, dates, ending, opening, opponent, notes and more. Numbers on Overview, Insights and Openings
  open the games behind them.
- Stars and a short lesson for a game, your score against one opponent, and **Scout**, which looks at another player's
  recent games without touching your statistics.
- Open .pgn files with the installed app (Chrome and Edge).

**Review and analysis**
- Reviews show where the game left the opening book, explain more mistakes, and lead on to the next game to review.
- Bulk reviews can be paused, resumed and retried.
- The analysis board opens and copies PGN with variations, has the opening explorer and tablebase, keeps named analyses,
  and can save a line as a game.
- **My games** in the explorer finds positions reached by any move order.

**Statistics**
- Insights has five tabs, with the kinds of mistakes you make, castling, queen trades, endgame types and clock use, and
  findings that say what to train.
- The change from the period before, custom date ranges, a **Rated only** filter, and points against expectation for each
  opening.

**Account sync**
- Repertoire, saved analyses, stars and lessons, puzzle sets, puzzles on repeat and preferences sync too. You can choose
  what one browser leaves out.
- See the browsers that are signed in and sign out the others. Change your email.
- Bring back deleted reviews and notes for 30 days.

**App**
- Board colours, coordinates and a colour-blind safe palette. Type your moves, and hear positions with a screen reader.
- Diagnostics to copy when something is wrong, and a check that repairs the library.

### Changed

- **Ratings are compared as they were before each game**, so scores against expectation differ from 2.10.0. Casual games
  no longer count for ratings, and two accounts on one site have separate rating lines. Chess.com games imported earlier
  count as rated until you download them again (**re-download all** on the Import page).
- Findings and weak puzzle themes are shown only when there are enough games to be sure.
- Opening lines have separate schedules for White and Black.
- Restoring a backup only adds what is missing and keeps the newer copy. It shows what is in the file first.
- Draws by repetition and by the fifty-move rule are scored as draws in reviews.
- Puzzle training downloads far fewer files, and good moves in puzzles from your own games are accepted.
- **Delete cloud copy** also signs out every browser of the account.
- The Lichess explorer now counts games near your rating by default, so it also sends the rating bands and speeds to
  lichess.org.
- Pages open faster, above all with large libraries, and imports are about twice as fast.
- Phones on their side get a board as tall as the screen. Text size, contrast, keyboard use and focus are better on
  every page.

### Fixed

- Notes are saved only after a real edit, and are no longer lost when you leave or switch games.
- Puzzle runs are saved as they go, so a reload loses nothing; Streak and Survival can be resumed.
- A game with an impossible date no longer blanks the app.
- Games keeps its filters, search and page when you come back or reload.
- Signing in never combines two libraries without asking, and signing out uploads what is waiting first.
- The daily puzzle counts once. The puzzle rating is right when two devices were used offline.
- The downloaded Full engine starts offline.
- /puzzles can be opened directly.

### Backend

- No database change. Upload the new code and keep your `config.php`: every new setting has a default.
- **Update the API together with the app.** An older API refuses the new kinds of data; the rest keeps syncing, and
  everything uploads after the API is updated and the app reloaded.
- New limits: `limits.site_bytes` stops uploads when all accounts together reach 10 GB (set it below what your hosting plan
  leaves for MySQL), `limits.upload_mb_per_day` is 1500 MB per account, and sign-in codes are limited per email too.
  `alert_email` gets a warning at 80% of the space.
- Deleted reviews and notes are kept for 30 days and cleared by the daily cron job `tools/cleanup.php`. Check that it runs.
- See `backend/SETUP.md` section 10.

## 2.10.0 — 2026-12-22

The opening trainer shows the mistakes club players really make.

### Added

- **Pitfalls** in the opening trainer: the common mistakes of each opening, how often they are played, and the moves that
  punish them. Pick one to see it on the board. Named traps moved to the same tab.
- A warning sign in the move list where many players go wrong on the next move.
- **Book** shows how often club players choose each move.

### Changed

- Book moves are ordered by how often they are played, so an opening's main line is now the most played one.

## 2.9.1 — 2026-12-21

Explore a puzzle after you solve it.

### Changed

- A solved puzzle now stays on screen instead of jumping to the next one. Press **Next puzzle** when you are ready.
- The "Jump to next puzzle" setting is gone.

### Added

- After a puzzle, move on the board to try your own ideas. Click any move of the line and play on from there. Your moves show on a "Your line" row, and **Reset** returns to the solution.

## 2.9.0 — 2026-12-21

An opening trainer for every opening, not only the ones you play.

### Added
- **Opening trainer** (in the sidebar, under Train). All 141 opening families and their 3,865 named lines from the
  lichess opening database. Find one by name (variation names like "Najdorf" work too), by first move, or among the
  ones you have played. The lines ship with the app, so the trainer works offline.
- Each opening opens on the board with its main line already in the move list. Step through it with the next button
  or the arrow keys; the name of each variation shows where it starts, and the board faces the side that chooses the
  opening.
- **Book** lists the named moves from the position on the board and where they lead; pick one to follow that line.
  **Variations** lists all of the opening's lines, **Traps** the lines named after a known trap (Noah's Ark, the
  Lasker Trap and others), and **Explorer** is the game review's opening explorer.
- Move a piece at any point to try your own move: every move is evaluated and judged, as on the analysis board. When a
  move leaves the book, the trainer says so and offers a way back, or links to the opening it transposed into.
- **Practice** tests you on a line from memory. You play your side, the app plays the other; a wrong move is taken
  back and counted, and after two tries the piece to move is highlighted. A finished line is scheduled for review:
  clean runs push the next review further out, mistakes bring it back sooner. Lines due for review are listed at the
  top of the trainer and counted on the opening's page.
- **Tactics** on an opening opens puzzles from games in that opening, and **Learn** on the Openings page opens the
  trainer for the opening you picked.

### Changed
- Practised opening lines are included in backups (backup files are now version 4; older backups still restore) and
  sync with your account.

### Backend
- The sync API accepts the new `openingDrill` item kind (practised opening lines). No database change and no new
  config. Deploy the backend together with the web app: an older API rejects the new kind, and sync stops until the API
  is updated. See `backend/SETUP.md` section 10.

## 2.8.0 — 2026-12-21

A new Insights page that explains why your results are what they are.

### Added
- **Insights** (in the sidebar, after Openings). It uses the same filters as the Overview, and the filters carry over
  between the two pages. Results are read as a score (a draw counts half) and compared with what your rating gaps
  predicted, so you see where you do better or worse than expected. Groups with fewer than 10 games are dimmed and
  never treated as a pattern.
- **What stands out** opens the page: up to five plain sentences about the biggest differences in your games, such as
  tilt after two losses, long sittings, a colour, a time of day, an opening, time trouble or your weakest phase. A
  sentence is only shown when the difference is large and the sample big enough that it is unlikely to be chance.
- **Results tab**: performance rating per site and time control, score against stronger and weaker opponents, upsets,
  streaks and sittings, when you play (a week-by-hour heatmap), game length, how your games end, your repertoire with
  each colour and the opponents you meet most.
- **Play quality tab**, from your reviewed games: accuracy and mistakes per phase next to your opponents', accuracy
  over time, how often you win a winning position and save a lost one, games you threw away (each opens the review at
  the move), and the winning chances your openings leave you with after move 10 and 15.
- **Time tab**, from the clock times in Chess.com and Lichess games: how often you and your opponents get into time
  trouble and what it costs, your score when ahead or behind on the clock at move 20, how much clock you have left
  by move, your mistakes under time pressure and games you lost on time in a better position.

### Changed
- Chess.com reports ratings after each game, so Insights works out the rating before it from your previous game in
  the same time control.
- After updating, the app rebuilds its game summaries once in the background to add the clock data, and builds a
  summary of each review for Insights. Both stay in this browser; nothing new is synced or backed up.
- Saved review scores now fill in steadily during a long bulk review instead of waiting for it to end.

## 2.7.1 — 2026-12-19

Faster reviews with the Full NNUE engine.

### Changed
- **Full NNUE reviews run more engines at once.** Reviews used to run two Full engines side by side. Now they run as
  many as your computer's memory and cores allow, up to 8. On a 6-core, 16 GB desktop that is 6, and reviews finish
  about 2.4 times as fast. Each Full engine also uses less memory, about 320 MB instead of 450 MB.
- Firefox and Safari don't report how much memory a device has, so they keep two Full engines, as do phones and
  tablets, which close tabs that use too much memory.
- Review time estimates for Full measured with two engines are rescaled to the new number until your next bulk review
  measures it again.

## 2.7.0 — 2026-12-18

Three ways to score a review: Lichess's own formulas (now the default), a Chess.com-style method and the original one.

### Added
- **Three review methods.** The engine analyses a game once, and that analysis is scored three ways. Every review saves
  all three scores, and the review summary shows each in its own tab:
  - **Lichess**: a faithful copy of lichess's formulas for accuracy, inaccuracies, mistakes and blunders, average
    centipawn loss and game phases. It agrees with lichess's own numbers when given the same evaluations.
  - **Chess.com style**: Chess.com's move classes, from Best to Blunder, plus Great, Brilliant and Miss, and an
    accuracy. Chess.com keeps its rules private, so the classes and accuracy were fitted to Chess.com's own labels on
    hundreds of games. They match its label about 60% of the time, and within one step about 85%. The estimated rating
    uses your Chess.com rating for Chess.com games.
  - **Original**: this app's earlier method, unchanged.
- Settings: pick the default method. It is the tab a review opens on, the accuracy the Games list and Overview show,
  and how puzzles from your games and the analysis board judge moves.

### Changed
- Reviews you already have get the other two scores in the background, worked out from the saved analysis without
  running the engine again. Signed-in devices sync all three scores with each review.
- Lichess's method doesn't label every move, so in its tab most moves have no badge, as on lichess.

### Fixed
- Bulk review: when one engine can't start, its positions go to the engines that did start instead of failing the
  game.

## 2.6.1 — 2026-12-17

Made a few UI tweaks in the review sidebar and reordered the puzzles navigation

## 2.6.0 — 2026-12-17

A new analysis board: play moves or set up any position, and see it evaluated as you go.

### Added
- **Analysis board** (Train group in the sidebar): play moves for both sides and see each one evaluated and classified,
  with the evaluation bar, the best-move arrow, variations and the better line under every error. Your moves stay in this
  browser until you press **New**.
- Analysis board: **Set up** a position by dragging pieces onto, around and off the board, or by pasting a FEN. The
  evaluation and best move follow every change, and you can play on from there.
- Puzzles: **Previous puzzle** returns to the puzzles of this visit, each as you left it.
- Puzzles: the stepping buttons, autoplay and keyboard shortcuts of the game review work under the puzzle board too.

### Changed
- Puzzles: a wrong move is taken back at once, so you can try again.
- Puzzles: a puzzle solved on the board leads straight to the next one. This is now on by default; you can turn it off.
- Puzzles: **View solution** keeps the position to solve on the board and shows the next move as an arrow, so you can step
  through the line yourself.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build.

## 2.5.1 — 2026-12-17

One header row per page, with search and status moved into the sidebar.

### Changed
- Pages start at the top of the window: the top bar is gone on desktop. Search, theme, sync and bulk-review status are in
  the sidebar, and each page has one row with its title and filters.
- Games: every filter is in one row, with a new Status filter, and 25 games per page by default.
- Openings: the list and the details scroll separately, and the most played opening is shown to start with.
- Puzzles: bigger board, and one row of tabs for every puzzle page instead of the mode cards.
- The puzzle tabs and the Overview time-control filter are joined button groups, like the colour picker on Openings.
- Import and Settings use two columns. The review board is bigger on short windows.

## 2.5.0 — 2026-12-17

Game review has a new layout: the numbers first, then the moves, with a much bigger board.

### Added

- The move list shows the better line under every inaccuracy, mistake, miss and blunder: the best move and up to five
  moves of its continuation. Click a move to step through the line with the arrow keys, or hover for a preview.
- **Key moments** has its own button under the board. It opens a panel with what happened at each turning point, the
  best line and the engine's other choices.

### Changed

- A review opens on the game's numbers: accuracy, move classifications, phases and ratings. **Start review** opens the
  moves, and the back button returns to the numbers. Click a count to go straight to that move.
- The board uses the full height of the window. On a 1440×900 window it is about 65% wider than before.
- **Learn from your mistakes** is now next to the move controls under the board. The better lines in the move list are
  hidden while you retry, so they don't give the answer away.
- Evaluation, Move times, Explorer and Share are tabs under the move list.
- The endgame tablebase is in the Explorer tab.

### Removed

- The Engine tab, with its written lines and search depth. The live engine still draws arrows and shows threats: turn
  them on in the board options, or press **L** and **X**.

### Fixed

- The file letters (a to h) were invisible when the board was shown from Black's side, in reviews and puzzles.
- Variations played after the last move of a game now show in the move list.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build.

## 2.4.0 — 2026-12-17

Best-move arrows now follow you into your own variations, and every engine arrow uses the same colours.

### Added

- The best-move arrow shows while you explore your own variations in a review, even with the Engine panel off. Press
  **Space** to play it. The **Best-move arrows** option turns it off.
- Settings explains what the arrow colours mean.

### Changed

- Engine arrows use one colour code in reviews and puzzles: green is the best move, blue is the only good move, grey is
  a close alternative (thinner means worse) and red is a threat.
- The Engine panel no longer draws arrows for moves that are clearly worse than the best one.
- When the live engine is on, the arrow for the move you missed in the game is fainter, so the move to play now stands
  out.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build.

## 2.3.0 — 2026-12-17

A new look for the board, a Puzzles page that no longer freezes, and a tidier Games page, above all on phones.

### Added

- New board pieces: the Fresca set by sadsnake1 (CC BY-NC-SA 4.0), shipped unmodified and credited in Settings.
- Pieces slide to their new square when a move is played. This is off if your device asks for reduced motion.
- A clear loading state for puzzles: an empty, pulsing board that says what it is doing, placeholders for the side
  card, and a spinner on **Next puzzle**. If a puzzle can't be loaded, a **Try again** button appears.
- The sidebar shows the app version.

### Changed

- The board uses Chess.com's default green colours.
- The next puzzle is fetched while you solve the current one, so it usually appears straight away.
- On the Games page, the header checkbox selects only the games on the current page. To review every game that matches
  your filters, use **Review all** or **Review these**.
- On tablets and computers, the Games table scrolls inside the page, so its header row and the page controls stay in
  view.
- On phones, the Games page has smaller game cards, and tapping a card opens the game. The filters sit behind a
  **Filters** button that shows how many are on.
- On phones, the bulk review status in the top bar is shorter, which leaves room for the search box.

### Fixed

- The Puzzles page no longer freezes when you have many reviewed games. With 300 reviewed games the first puzzle took
  over 30 seconds on a test machine; it now takes about a second.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build. The new pieces are licensed for
non-commercial use only, so a commercial host must replace the files in `public/pieces/fresca/`.

## 2.2.0 — 2026-12-16

Reviews can now use almost all of your processor, and the screen stays on while they run.

### Added

- A **Speed** choice in the bulk review dialog. **Maximum** uses all processor cores but one (up to 16 engines), on
  phones too. On a 6-core laptop it took 25% less time than before. **Balanced** works as before and leaves more room
  for other apps. The choice is hidden when it would make no difference, for example on 4-core devices.
- The screen stays on during a bulk review while the tab is showing, in browsers that allow it, so a phone's screen
  timeout doesn't pause a long run.

### Changed

- **Maximum** is the default, for single-game reviews too. Pick **Balanced** if other apps feel slow or the device gets
  hot during a review. The first estimate after updating may be a range until one run has been measured.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build.

## 2.1.0 — 2026-12-16

Game reviews are much faster, and the app now tells you realistically how long a bulk review will take.

### Changed

- Game reviews are much faster on computers with several cores: on a 6-core laptop, 30 games took 8 minutes instead of
  20. Reviews use more of your processor (up to 8 engines), share long games between engines and no longer spend up to
  10 seconds on a single hard position. Reviewing one game uses all the engines too. Saved reviews stay valid.
- The estimated time for a bulk review is measured on your device instead of guessed, and gets better after each run.
  The time left counts positions, so it is steady from the start.

### Fixed

- The Accuracy column in the Games list no longer flickers while a bulk review runs.
- Double-clicking or dragging on the board no longer selects text or opens the selection menu in Edge.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build.

## 2.0.0 — 2026-12-15

A new look. Every screen has been rebuilt on a modern component system, so buttons, menus, dialogs and tables look
and behave the same everywhere. Your data, reviews and settings are untouched.

### Changed

- New buttons, inputs, dropdowns, checkboxes, tabs, dialogs and pop-overs across the whole app, with the same light
  and dark themes. Menus and dialogs trap focus, close with Escape and work better with a keyboard.
- The Games list is a proper table with a new footer: how many games are shown or selected, **Rows per page**, "Page x
  of y" and first / previous / next / last buttons. It still loads one page at a time, so large libraries stay fast.
- Icons are redrawn in a single consistent style.
- Overview, Openings, Review, Puzzles, Import, Settings and the sign-in and first-sync dialogs got a visual pass:
  cleaner spacing, borders and cards. Phones and tablets keep their layouts.
- The app loads a smaller, tidier stylesheet.

### Backend

No API changes in this release. Self-hosters only need to deploy the new web build.

## 1.2.0 — 2026-12-15

You can now filter the Games list by site, and every game shows which site it came from. Accuracy scores are a little
higher and closer to Chess.com's.

### Added

- The Games list has a **Platform** filter (Chess.com, Lichess, PGN), which works together with the other filters.
- Games show their site on the Overview cards, in the Openings game list and on the review page.
- Settings has a **Delete all reviews** button. It removes your saved engine reviews and keeps your games and
  annotations. Reviewed games go back to unreviewed, so you can run a fresh analysis.

### Changed

- The Games list now shows 10 rows per page by default (it was 50). If you picked a size before, it is kept.
- Accuracy is calculated with a gentler curve, so new reviews score about 1 to 5 points higher, most on strong games.
  This matches Chess.com's accuracy better. Reviews you already saved keep their old accuracy; run a review again to
  update one.

## 1.1.0 — 2026-12-15

Chess Stats now copes with libraries of tens of thousands of games, and the Overview keeps your Chess.com, Lichess and
PGN ratings apart.

### Added

- The Games table shows the accuracy of each reviewed game.
- The Games list is paginated. Pick 5 to 100 rows per page; the choice is remembered.
- An interrupted bulk review can be resumed. If you close or reload the tab mid-run, a **Resume review** button in the
  top bar carries on with the games that were left, and the top bar shows the time left.
- Before a big bulk review, the dialog shows how much browser storage it will need and warns when it may not fit.
- Backups now include your engine reviews and board annotations, and restoring brings them back.

### Changed

- The Overview rating card shows one line per site (Chess.com, Lichess, PGN) instead of mixing them into one series.
- The Games list, search, the To review queue and the sidebar counts are much faster and use far less memory on a
  large library. They no longer load every game.
- The Openings list shows the top 60 families first, with a **Show all** button.
- Backups are written as `.jsonl` a page at a time, so even a very large library exports. Older `.json` backups still
  restore.
- Account sync is faster. It sends and receives bigger batches, and an idle sync no longer scans your whole library.

### Fixed

- Typing in the Games search no longer stalls on a big library.
- Changing a Games filter no longer blanks the page while the new results load.

## 1.0.0 — 2026-12-15

The first major version of Chess Stats. Review accuracy is closer to Chess.com, and the app is easier to use on
phones and tablets.

### Changed

- Accuracy in game reviews is now calibrated against Chess.com's own scores. In our test games the average gap fell
  from about 8 points to about 6, so treat it as an estimate. Your saved reviews pick up the new numbers without a
  new analysis, so expect them to change.
- The estimated game rating is more realistic, and usually lower than before.
- On phones, wide tables (games, openings, imports, puzzle results by theme) are now easy-to-read cards.
- On phones and small tablets, the review summary compares both players in one table. While you retry a mistake, the
  prompt sits right under the board.
- On phones and tablets, picking an opening shows its details above the list, with a button back to all openings.
- On phones, the puzzle menu scrolls sideways and search results use the full width of the screen.

### Fixed

- On phones, the board options menu in a review no longer runs off the left edge of the screen.
- The number on the evaluation bar is no longer cut off. It now shows one decimal.
- The middlegame and endgame labels on the evaluation graph are no longer cut off near the right edge.

## 0.2.0 — 2026-12-15

### Added

- Sync your games from Lichess by username on the Import page. It needs a Lichess API token, which you enter there. Later syncs only download games played since the last one.

### Changed

- The Lichess API token field moved from Settings to the Import page, next to Lichess sync. The explorer still uses it.

### Fixed

- Lichess correspondence games are now counted as daily games.

## 0.1.0 — 2026-12-14

The first release of Chess Stats: a private home for all your chess games, running and storing everything in your
browser.

### Added

- Import games from Chess.com (one-click sync by username), Lichess or any PGN into one library. Duplicates across
  sites are removed, and openings are named from the actual positions, so transpositions are caught.
- Overview, Games and Openings pages: results, rating history, monthly form, splits by colour, time control and
  ending, and an opening tree of your own games. **To review** lists your unreviewed losses from the last 30 days.
- Game review with Stockfish 19 in the browser: move classifications, accuracy, estimated rating, eval graph, best
  lines, a coach, an analysis board with your own variations and comments, "Learn from your mistakes", the lichess
  opening explorer and tablebase (opt-in), and annotated PGN export. Bulk review analyses many games in the
  background.
- Puzzles from the 5.6 million lichess puzzles: rated training with a Glicko-2 rating, themes, openings, Storm,
  Streak, Rush, a daily puzzle, puzzles made from your own mistakes, and a puzzle dashboard.
- Settings: usernames, light and dark theme, review preferences, and JSON backup and restore.
- Install Chess Stats as an app. It opens and reviews games offline, and asks before updating so a bulk review is
  never cut short.
- Optional account (email code, no password) that backs up and syncs games, reviews, annotations, usernames and
  puzzle progress between browsers. A new browser signing in to a large library shows what is coming, the download
  size and live progress. Without an account nothing leaves your browser.

### Backend

- First release of the PHP 8.1+ / MySQL sync API for shared hosting. Set it up with `backend/SETUP.md` (sections 4
  to 6): create the database, import `database/schema.sql`, upload the backend zip and create `config/config.php`.
