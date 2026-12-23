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
- **Personal tie-ins.** Your reviewed opening mistakes for the family (Openings shows where your games leave the book).
- **Tabs under the board on phones.** A pick in Book or Pitfalls scrolls the board into view; moving the tabs directly under the board would save
  the scrolling.
- **Written notes** (plans and typical ideas) for the 20–30 most played openings, written for this app.

## Playing against the engine

- **A perfect defender.** In endgames with up to 7 pieces, answer from the lichess tablebase when it is turned on.
- **Replies people play.** Let the other side choose among the moves club players make in the position, instead of a weakened engine.
- **Results on every device.** Endgame results are in the backup but don't sync. They need a sync kind of their own that joins both sides' results.

## Training

- **Training next to results.** Show puzzle and practice activity beside the rating and the score. Worth building once spaced repetition has given
  people some months of data.
- **How likely players at your level are to find a move** (Maia-3). Try the 10.8 MB model in a throwaway page first, and settle its AGPL licence
  against the non-commercial piece set before building anything.

## Games and import

- **Chess960 and games from a set-up position.** They are left out and counted as skipped. Full support touches the import, the board, the engine
  and the statistics, so it waits until someone asks.
- **Free tags** on games, beside the star and the lesson.
- **CSV and Anki export**, beside the PGN export.
- **Receiving .pgn files from other apps on Android** (a share target). It needs a service worker of our own instead of the generated one. Opening files
  with the installed app on a computer works.
- **Duplicates without a link.** A downloaded PGN that lacks both the start time and the link of the game is still added a second time.

## Account and sync

- **End-to-end encryption** of the cloud copy. A forgotten passphrase would lose the copy. Settings says plainly that the owner
  of the server can read it.
- **Running total of the stored size.** The server adds up all items of an account on every upload. Keep the total on the user row once a large
  account is really slow; it needs a new column, so a migration.
- **Enforce the Content-Security-Policy.** It is report-only (`public/.htaccess`). Join it with the enforced header after a release or two without
  reports.

## Accessibility and checks

- **A square cursor on the board**, and reading a position square by square. Moves can be typed and the last move is spoken today.
- **Browser tests** of the main paths in `check.yml`; only the logic has automated tests.

## Next change of the review format

Both change what a review stores, so they wait for the next time `REVIEW_VERSION` goes up anyway (every game is then
analysed again):

- **Smaller reviews.** Drop the position text of each ply (it follows from the moves) and pack the engine lines.
- **Move history for the engine.** Send the moves before a position with it, so repetitions are seen while the game is
  still going on. Today only the end of a game drawn by repetition or the fifty-move rule counts as a draw.
