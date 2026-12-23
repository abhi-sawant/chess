# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Anyone who plays chess online (Chess.com, Lichess or any site that exports PGN) and wants to understand and improve
their own play. They use it at a desk for full game reviews and on a phone to check stats or look back over a review.
Each player works only with their own library: there are no social or shared features. An optional account exists only
to back up and sync a player's own data between their browsers.

## Product Purpose

A private home for all of a player's games. It imports them from any site, shows win/loss, rating and opening stats,
and reviews individual games with Stockfish. Success means players can see where they win and lose, and learn from
specific mistakes, without handing their games to a service.

## Positioning

- **Private by default:** everything runs and is stored on the device (IndexedDB, Stockfish in WebAssembly). No game is
  uploaded unless the player signs in to the optional account. Syncing from a site sends only the username (and the API
  token to Lichess). The lichess explorer and tablebase are off by default and send the position FEN (the explorer also
  sends the rating range and speeds to count, and the Lichess token when one is set).
- **Across sites:** Chess.com and Lichess account sync, Chess.com months or bulk exports, and any PGN go into one library,
  deduplicated by a fingerprint of players, start time and moves.
- **Free deep review:** Lichess's accuracy formulas (the default) or Chess.com-style move classifications, eval graph,
  best lines and "learn from your mistakes" retry, with no paywall or daily limit.
- **Honest openings:** openings are named from the actual positions (lichess CC0 dataset, EPD lookup), so
  transpositions are caught; each site's own label is kept only for comparison.

## Operating Context

- Workflow: sync a Chess.com or Lichess account on Import (or paste/drop files and set usernames in Settings, so games are
  matched to the player's side) → browse the Overview, Games, Openings and Insights → open a game's Review → train on
  puzzles and openings.
- Reviews are long, focused sessions at a desk (board, move list, evaluation graph, keyboard shortcuts via `?`).
  Phone use is quick checking of stats and past reviews.
- Without an account, data lives only in this browser; clearing site data loses it, so Settings offers backup
  export/restore.

## Capabilities and Constraints

- Views: Overview, Games, Openings, Insights (`/insights`), Review (`/game/:id/review`), Puzzles, Opening trainer
  (`/openings/learn`), Endgames (`/endgames`), Analysis board (`/analysis`), Import, Settings.
- Insights: results against the score the rating gaps predicted, play quality from the reviewed games, and clock use,
  led by a few plain-language findings that are only shown when the difference is large enough.
- Opening trainer: all 141 opening families and their 3,865 named lines (CC0), stepped through on a board with
  engine-judged variations, move popularity, common club-player mistakes with the moves that punish them, and practice
  from memory with spaced repetition. Practice is stored on the device and synced with the optional account.
- Repertoire (`/openings/repertoire`): the player's move per position for each side, started from their games, with the popular
  replies it lacks, where their games leave it, and practice of its lines.
- Analysis board: analyses saved by name, and a line saved as a game.
- New games: one button syncs every account synced before, and offers a review of the new losses. Checking when the app
  opens and reviewing new games after a sync are off until turned on.
- Scouting (`/scout`): another player's recent public games, fetched on request and kept apart from the user's own data.
- Playing a position out against Stockfish (`/play`), from a review, the analysis board or a thrown game, with a chosen side and
  strength; 18 basic endgames with a win or draw goal, and endgames the player spoiled. Results are in the backup, not synced.
- Puzzles: the lichess open puzzle database (CC0, ~6.2M) served as static shards: rated training with a Glicko-2
  puzzle rating and difficulty, themes in categories, puzzles by opening, Puzzle Storm, Streak, Rush (3 min, 5 min,
  Survival), a daily puzzle, a dashboard of strengths and improvement areas, history, spaced repetition of missed puzzles, puzzles made from the
  player's own reviewed mistakes, guessing the moves of a reviewed game, finding the blunder among a few moves, and
  puzzle sets repeated in cycles. Progress is stored on the device and synced with the optional account.
- Engines: Stockfish 19 Lite (default), Lite multi-thread (needs COOP/COEP cross-origin isolation, falls back to Lite),
  Full NNUE (~94 MB, opt-in download, cached).
- Review features: three review methods over one stored analysis (Lichess, Chess.com style, the app's original);
  interactive analysis board with variations, comments and drawn arrows/circles; live engine that draws 1–5 candidate
  moves as arrows, with a threat mode; coach explanations; estimated game rating (not with the Lichess method); ACPL;
  per-phase accuracy; move-time chart from `%clk`; opt-in lichess explorer and tablebase; annotated PGN export; bulk
  review of many games in the background.
- Supports light and dark mode (follows the system unless the player picks one).
- Must stay usable on a phone as well as desktop.
- Offline-first: everything works without an account. The optional sync backend (`backend/`, PHP + MySQL) only
  stores data; analysis stays on the device. No analytics.

## Brand Commitments

- Name: "Chess Stats".
- Voice in the UI is plain and direct, reassuring about privacy ("on your device. Nothing is uploaded.").
- Stockfish is GPLv3: the license, source notice and credits in Settings must stay whenever the app is distributed.

## Evidence on Hand

- `games-data.json`: a real Chess.com bulk export, used as the import test fixture.
- `demo-data.json`: the same kind of export with all names anonymised, for trying features on real games.
- `src/openings/openings.json` and `lines.json`: generated from lichess-org/chess-openings (CC0).
- `src/openings/opening-data.json`: move popularity and common mistakes, from the lichess opening explorer and Stockfish.
- No testimonials, users or benchmarks exist; do not invent any.

## Product Principles

1. A player's games never leave the device unless they turn on an option that clearly says what it sends.
2. Show the truth of the games (positions, engine evals, real clocks) over site-provided labels or guesses.
3. Every number should lead somewhere the player can learn from: a stat to its games, a game to its mistakes.
4. Built for players serious about improving: depth and density over onboarding and hand-holding.

## Accessibility & Inclusion

- Works on phone and desktop, in both light and dark mode, with the browser's text size at 200% and with reduced motion.
- Text has at least 4.5:1 contrast. Results, moves and on/off states are never told by colour alone.
- Every page can be used by keyboard: moves can be typed on every board, and screen readers hear the last move, page
  changes and finished work. Reading a whole position square by square is not covered yet.
- Runs in Chrome and Edge 111, Firefox 128 and Safari 16.4, or newer.
