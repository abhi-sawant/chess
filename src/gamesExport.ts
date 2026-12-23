// Several games as one PGN file. Read and written a page at a time (each page its own Blob, which the browser can keep
// outside the JS heap), so a 100k library never becomes one giant string. Runs in gamesExport.worker.ts.
import { db, type Annotation, type Game } from './db/schema';
import { buildReview } from './review/buildReview';
import { parseClocks } from './review/clocks';
import type { ReviewMethod } from './review/methods';
import { annotatorOf, exportPgn } from './review/pgnExport';
import { pgnNotes } from './review/pgnImport';
import { fromMoves, sameGame } from './review/tree';
import type { StoredReview } from './review/types';

const PLAIN_PAGE = 500;
const ANNOTATED_PAGE = 25; // reviews are tens of KB each

/** One game with its review and notes, as the review page exports it; as it was imported when it has neither. */
export function annotatedPgn(
  game: Game,
  stored: StoredReview | undefined,
  notes: Annotation | undefined,
  method: ReviewMethod,
): string {
  const reviewed = stored && stored.version >= 1 && stored.plies.length === game.moves.length + 1 ? stored : undefined;
  if (!reviewed && !notes) return game.pgn;
  const base = fromMoves(game.moves);
  // without saved notes, the ones the PGN came with, as the review page shows them
  const own = notes && sameGame(notes.tree, base) ? notes : pgnNotes(game.pgn, base);
  if (!reviewed && !own) return game.pgn;
  return exportPgn({
    pgn: game.pgn,
    tree: own?.tree ?? base,
    review: reviewed ? buildReview(game, reviewed.plies, method) : null,
    clocks: parseClocks(game.pgn, game.timeControl, game.moves.length),
    shapes: own?.shapes,
    annotator: reviewed && annotatorOf(reviewed, method),
  });
}

/** The games in the order of `ids`. `annotated`: the method that judges the moves; without it, as they were imported. */
export async function gamesPgn(
  ids: string[],
  { annotated, onProgress }: { annotated?: ReviewMethod; onProgress?: (done: number) => void },
): Promise<Blob> {
  const parts: Blob[] = [];
  const size = annotated ? ANNOTATED_PAGE : PLAIN_PAGE;
  for (let i = 0; i < ids.length; i += size) {
    const page = ids.slice(i, i + size);
    const [games, reviews, notes] = await Promise.all([
      db.games.bulkGet(page),
      annotated ? db.reviews.bulkGet(page) : [],
      annotated ? db.annotations.bulkGet(page) : [],
    ]);
    const texts = games.flatMap((g, k) =>
      g ? (annotated ? annotatedPgn(g, reviews[k], notes[k], annotated) : g.pgn) : [],
    );
    if (texts.length) parts.push(new Blob(texts.map((t) => `${t.trim()}\n\n`)));
    onProgress?.(Math.min(i + size, ids.length));
  }
  return new Blob(parts, { type: 'application/x-chess-pgn' });
}
