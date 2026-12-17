# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person: the owner, an online player (Chess.com, plus Lichess and other PGN sources) who wants to understand and
improve their own play. They use it at a desk for full game reviews and on a phone to check stats or look back over a
review. No other audiences or multi-user features. An optional account exists only to back up and sync the owner's
own data between their browsers.

## Product Purpose

A private home for all of one player's games. It imports them from any site, shows win/loss, rating and opening stats,
and reviews individual games with Stockfish. Success means the owner can see where they win and lose, and learn from
specific mistakes, without handing their games to a service.

## Positioning

- **Fully private:** everything runs and is stored on the device (IndexedDB, Stockfish in WebAssembly). Nothing is
  uploaded. The optional lichess explorer and tablebase are off by default and send only a position FEN.
- **Across sites:** Chess.com months or bulk exports, Lichess and any PGN go into one library, deduplicated by a
  fingerprint of players, start time and moves.
- **Free deep review:** Chess.com-style move classifications, accuracy, eval graph, best lines and "learn from your
  mistakes" retry, with no paywall or daily limit.
- **Honest openings:** openings are named from the actual positions (lichess CC0 dataset, EPD lookup), so
  transpositions are caught; each site's own label is kept only for comparison.

## Operating Context

- Workflow: export games from Chess.com/Lichess → paste or drop on Import → set usernames in Settings so games are matched
  to the owner's side → browse the Dashboard, Games and Openings → open a game's Review.
- Reviews are long, focused sessions at a desk (board, move list, engine panel, keyboard shortcuts via `?`).
  Phone use is quick checking of stats and past reviews.
- Data lives only in this browser; clearing site data loses it, so Settings offers backup export/restore.

## Capabilities and Constraints

- Views: Dashboard, Games, Openings (with explorer), Import, Settings, Review (`/game/:id/review`), Puzzles,
  Analysis board (`/analysis`).
- Puzzles: the lichess open puzzle database (CC0, ~5.6M) served as static shards: rated training with a Glicko-2
  puzzle rating and difficulty, themes in categories, puzzles by opening, Puzzle Storm, Streak, Rush (3 min, 5 min,
  Survival), a daily puzzle, a dashboard of strengths and improvement areas, history, and puzzles made from the
  owner's own reviewed mistakes. Progress is stored on the device and synced with the optional account.
- Engines: Stockfish 19 Lite (default), Lite multi-thread (needs COOP/COEP cross-origin isolation, falls back to Lite),
  Full NNUE (~94 MB, opt-in download, cached).
- Review features: interactive analysis board with variations, comments and drawn arrows/circles; live engine with 1–5
  lines and threat mode; coach explanations; estimated game rating; ACPL; per-phase accuracy; move-time chart from
  `%clk`; annotated PGN export.
- Supports light and dark mode (follows the system).
- Must stay usable on a phone as well as desktop.
- Offline-first: everything works without an account. The optional sync backend (`backend/`, PHP + MySQL) only
  stores data; analysis stays on the device. No analytics.

## Brand Commitments

- Name: "Chess Stats".
- Voice in the UI is plain and direct, reassuring about privacy ("entirely on your device. Nothing is uploaded.").
- Stockfish is GPLv3: the license, source notice and credits in Settings must stay whenever the app is distributed.

## Evidence on Hand

- `games-data.json`: the owner's real Chess.com bulk export, used as the import test fixture.
- `src/openings/openings.json`: generated from lichess-org/chess-openings (CC0).
- No testimonials, users or benchmarks exist; do not invent any.

## Product Principles

1. The owner's games never leave the device unless they turn on an option that clearly says what it sends.
2. Show the truth of the games (positions, engine evals, real clocks) over site-provided labels or guesses.
3. Every number should lead somewhere the owner can learn from: a stat to its games, a game to its mistakes.
4. Built for one serious user: depth and density over onboarding and hand-holding.

## Accessibility & Inclusion

No specific requirement established beyond working on phone and desktop in both light and dark mode.
