# Future enhancements

Ideas that are planned but deliberately not built yet. Add to this list when something is set aside; remove an entry
when it ships.

## Opening trainer

The first version (browse every opening family, step through its named lines, explore variations judged by the
engine, named traps, links to the opening's puzzles) is built from the CC0 `lichess-org/chess-openings` lines only.
Set aside:

- **Common mistakes and pitfalls per position.** No ready dataset exists. Plan: a one-time build script
  (`npm run opening-data`, cached in `.cache/`, output committed so the app stays offline) that asks the lichess
  opening explorer (CC0 game data) how often each move is played at club level (about 1200–1800) and by masters,
  evaluates the popular moves with Stockfish in Node, and keeps the moves played often (at least 5% and N games) that
  the `lichess` review method judges an inaccuracy, mistake or blunder, with the refutation line and how players
  scored after it. A popular blunder with a big refutation is labelled a **Trap**. UI: a Pitfalls panel ("22% of club
  players play 5…Nf6? here, which loses to 6.Bxf7+"), markers in the move list, one click to load the refutation as a
  variation, for both sides.
  - Needs a Lichess personal API token (no scopes; the explorer only requires being signed in), read from an
    environment variable by the script, never committed.
- **Order variations by popularity.** The same script would rank each position's book continuations by how often they
  are played, so the main line comes first (the first version uses a heuristic).
- **Longer lines.** The dataset's lines are short (median 9 plies). Extend each line with the masters' most played
  moves up to about ply 20–24, or until the games run out.
- **Practice mode.** Play your side while the app answers from the book; quiz deviations, with spaced repetition.
  Needs a Dexie table (`openingProgress`, new schema version), a sync adapter (`sync/kinds.ts` and
  `backend/src/Sync.php`) and a backup version bump.
- **Personal tie-ins.** "Where you left book" in your own games of that opening, and your reviewed opening mistakes for
  the family.
- **Written notes** (plans and typical ideas) for the 20–30 most played openings, written for this app.
