// Puzzles made from the owner's own reviewed games: each mistake, miss or blunder becomes
// "find the better move", set up by the opponent's previous move.
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import type { ChessDB, Game } from '../db/schema';
import { moveWins, uciToSan } from '../review/buildReview';
import { classify, THRESHOLDS } from '../review/classify';
import { judgeByWin } from '../review/retry';
import type { StoredReview } from '../review/types';
import { moverPct, winPct } from '../review/winProbability';
import type { Puzzle } from './types';

const KINDS = new Set(['mistake', 'miss', 'blunder']);

/** How many of the newest reviewed games feed the "from your games" puzzles. */
const MY_PUZZLE_GAMES = 300;

/**
 * Gives the same mistakes as `buildReview`, about 9x faster: the stored evals alone rule out most moves, so legal
 * moves and SAN are only worked out for the few that lost enough to count.
 */
export function puzzlesFromGame(
  game: Pick<Game, 'id' | 'moves' | 'opening' | 'myColor' | 'myRating' | 'playedAt'>,
  stored: Pick<StoredReview, 'plies'>,
): Puzzle[] {
  if (!game.myColor) return [];
  const me = game.myColor === 'white' ? 'w' : 'b';
  const { plies } = stored;
  const n = Math.min(game.moves.length, plies.length - 1);
  const chess = new Chess();
  const out: Puzzle[] = [];
  let uci = '';
  for (let ply = 1; ply <= n; ply++) {
    const setup = uci;
    const m = chess.move(game.moves[ply - 1]);
    uci = m.from + m.to + (m.promotion ?? '');
    if (m.color !== me || ply < 2) continue;

    const before = plies[ply - 1];
    const { bestUci, winBest, winAfter } = moveWins(before, plies[ply], uci, me);
    if (!bestUci || winBest - winAfter <= THRESHOLDS.inaccuracy) continue;
    const { cls } = classify({
      playedUci: uci,
      bestUci,
      winBest,
      winAfter,
      legalMoves: new Chess(before.fen).moves().length,
      isBook: ply <= game.opening.plies,
      isSacrifice: false, // only matters for good moves
    });
    if (!KINDS.has(cls)) continue;

    const alsoOk = before.lines
      .filter((l) => judgeByWin(winBest, moverPct(winPct(l), me)) === 'best')
      .map((l) => l.pv[0])
      .filter((u) => u && u !== bestUci && u !== uci && uciToSan(before.fen, u));
    out.push({
      id: `g-${game.id}-${ply}`,
      fen: plies[ply - 2].fen,
      moves: [setup, bestUci],
      rating: game.myRating ?? 1500,
      rd: 0,
      popularity: 0,
      plays: 0,
      themes: ['mine', cls, ply <= 20 ? 'opening' : 'middlegame'],
      openings: game.opening.family ? [game.opening.family.replace(/ /g, '_')] : [],
      source: 'mine',
      gameId: game.id,
      ply,
      alsoOk,
    });
  }
  return out;
}

/** Puzzles already built, per game. `stamp` changes when the game is re-reviewed or its owner's side changes. */
export type MineCache = Map<string, { stamp: string; puzzles: Puzzle[] }>;

/**
 * Puzzles from the newest reviewed games (newest first). Runs in the puzzle worker. Games in `cache` are not
 * rebuilt, so a new review during a bulk run only costs that one game.
 */
export async function buildMyPuzzles(db: ChessDB, cache: MineCache): Promise<Puzzle[]> {
  // only the newest reviewed games: loading every review (tens of KB each) would not scale to a big library
  const ids = await db.gameFacts
    .where('[reviewed+playedAt]')
    .between([1, Dexie.minKey], [1, Dexie.maxKey])
    .reverse()
    .filter((f) => !!f.myColor)
    .limit(MY_PUZZLE_GAMES)
    .primaryKeys();
  const [reviews, games] = await Promise.all([db.reviews.bulkGet(ids), db.games.bulkGet(ids)]);
  const old = new Map(cache);
  cache.clear();
  const out: Puzzle[] = [];
  ids.forEach((id, i) => {
    const r = reviews[i];
    const g = games[i];
    if (!r || !g) return;
    const stamp = `${r.createdAt}|${g.myColor}|${g.myRating}`;
    let hit = old.get(id);
    if (hit?.stamp !== stamp) {
      hit = { stamp, puzzles: [] };
      try {
        hit.puzzles = puzzlesFromGame(g, r);
      } catch {
        /* skip broken review */
      }
    }
    cache.set(id, hit);
    out.push(...hit.puzzles);
  });
  return out;
}
