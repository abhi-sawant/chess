# Changelog

All notable changes to Chess Stats, the web app and its optional sync API. Versions follow
[Semantic Versioning](https://semver.org/); one version covers both the app and the API. Each release has a
`## X.Y.Z — YYYY-MM-DD` section, written by the `/release` skill. Pushing a new version with its section to `master`
publishes it as a GitHub Release (`.github/workflows/release.yml`).

## Unreleased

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
