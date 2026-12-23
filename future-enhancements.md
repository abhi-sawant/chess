# Future enhancements

Ideas that are planned but deliberately not built yet. Add to this list when something is set aside; remove an entry
when it ships.

## Opening trainer

The first version (browse every opening family, step through its named lines, explore variations judged by the
engine, named traps, links to the opening's puzzles, practice of a line with spaced repetition) was built from the CC0
`lichess-org/chess-openings` lines; common mistakes and move popularity came later (`npm run opening-data`). Set aside:

- **Longer lines.** The dataset's lines are short (median 9 plies). Extend each line with the most played
  moves up to about ply 20–24, or until the games run out. Masters games would suit this best, but check the terms for
  reusing the explorer's masters data first.
- **Practice all lines of an opening.** Practice drills one line. A mode where the app picks its replies among all the
  book moves (and the user may answer with any book move) would cover a whole repertoire in one run.
- **Personal tie-ins.** "Where you left book" across your own games of that opening (a review shows it for one game), and your reviewed opening mistakes for
  the family.
- **Written notes** (plans and typical ideas) for the 20–30 most played openings, written for this app.

## Playing against the engine

- **A perfect defender.** In endgames with up to 7 pieces, answer from the lichess tablebase when it is turned on.
- **Replies people play.** Let the other side choose among the moves club players make in the position, instead of a weakened engine.
- **Results on every device.** Endgame results are in the backup but don't sync. They need a sync kind of their own that joins both sides' results.

## Next change of the review format

Both change what a review stores, so they wait for the next time `REVIEW_VERSION` goes up anyway (every game is then
analysed again):

- **Smaller reviews.** Drop the position text of each ply (it follows from the moves) and pack the engine lines.
- **Move history for the engine.** Send the moves before a position with it, so repetitions are seen while the game is
  still going on. Today only the end of a game drawn by repetition or the fifty-move rule counts as a draw.
