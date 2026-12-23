// Puzzles made from the owner's own reviewed games: each mistake, miss or blunder becomes
// "find the better move", set up by the opponent's previous move.
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import type { ChessDB, Game } from '../db/schema';
import { chesscomRating, moveWins, uciToSan, type ReviewGame } from '../review/buildReview';
import { SCORERS } from '../review/methods';
import { lichessDivision } from '../review/methods/lichess';
import { chesscomMayBeError } from '../review/methods/chesscom';
import { judgeLichess } from '../review/methods/lichessReview';
import type { JudgedMove, MoveInput } from '../review/methods/types';
import { detectPhases, phaseOf } from '../review/phases';
import { judgeByWin } from '../review/retry';
import type { Phases, ReviewMethod, StoredReview } from '../review/types';
import { moverPct, winPct } from '../review/winProbability';
import { MY_PUZZLE_GAMES } from './mine';
import type { Puzzle } from './types';

const KINDS = new Set(['mistake', 'miss', 'blunder']);

/** The original method calls a move a mistake only past this win% loss against the best line. */
const MIN_LOSS = 10;

/** The game's phases as the review with this method shows them. */
function phasesOf(plies: StoredReview['plies'], bookPlies: number, method: ReviewMethod): Phases {
  const fens = plies.map((p) => p.fen);
  if (method !== 'lichess') return detectPhases(fens, bookPlies);
  const { middle, end } = lichessDivision(fens);
  return { middlegame: middle, endgame: end };
}

/**
 * Gives the same mistakes as `buildReview` with `method` (the default from Settings), about 9x faster: the stored evals alone rule
 * out most moves, so legal moves and SAN are only worked out for the few that lost enough to count.
 */
export function puzzlesFromGame(
  game: Pick<Game, 'id' | 'moves' | 'opening' | 'myColor' | 'myRating' | 'opponent' | 'playedAt'> & ReviewGame,
  stored: Pick<StoredReview, 'plies'>,
  method: ReviewMethod,
): Puzzle[] {
  if (!game.myColor) return [];
  const me = game.myColor === 'white' ? 'w' : 'b';
  const { plies } = stored;
  const n = Math.min(game.moves.length, plies.length - 1);
  const chess = new Chess();
  const out: Puzzle[] = [];
  let uci = '';
  let setupSan = '';
  /** worked out for the first mistake */
  let phases: Phases | undefined;
  for (let ply = 1; ply <= n; ply++) {
    const setup = uci;
    const prevSan = setupSan;
    const m = chess.move(game.moves[ply - 1]);
    uci = m.from + m.to + (m.promotion ?? '');
    setupSan = m.san;
    if (m.color !== me || ply < 2) continue;

    const before = plies[ply - 1];
    const { bestUci, winBest, winAfter } = moveWins(before, plies[ply], uci, me);
    if (!bestUci) continue;
    /** `legal`: work the legal moves out (chess.js), only for the methods that need them */
    const input = (p: number, san: string, u: string, c: 'w' | 'b', legal = true): MoveInput => ({
      ply: p,
      color: c,
      san,
      uci: u,
      // lichess never looks at the legal moves
      legalMoves: legal ? new Chess(plies[p - 1].fen).moves().length : 2,
      isBook: p <= game.opening.plies,
      before: plies[p - 1],
      after: plies[p],
      rating: chesscomRating(game, c),
      bookPlies: game.opening.plies,
    });
    let cls: string;
    if (method === 'lichess') {
      // pure arithmetic on the evals: cheap enough for every move
      cls = judgeLichess(input(ply, m.san, uci, me, false)).cls;
    } else {
      if (
        method === 'chesscom' ? !chesscomMayBeError(input(ply, m.san, uci, me, false)) : winBest - winAfter <= MIN_LOSS
      ) {
        continue;
      }
      const opp = me === 'w' ? 'b' : 'w';
      const prevInput = input(ply - 1, prevSan, setup, opp);
      const prev: JudgedMove = { ...prevInput, ...SCORERS[method].judge(prevInput) };
      cls = SCORERS[method].judge(input(ply, m.san, uci, me), prev).cls;
    }
    if (!KINDS.has(cls)) continue;

    phases ??= phasesOf(plies, game.opening.plies, method);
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
      themes: ['mine', cls, phaseOf(ply, phases)],
      openings: game.opening.family ? [game.opening.family.replace(/ /g, '_')] : [],
      source: 'mine',
      gameId: game.id,
      ply,
      from: { opponent: game.opponent, playedAt: game.playedAt, played: m.san },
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
export async function buildMyPuzzles(db: ChessDB, cache: MineCache, method: ReviewMethod): Promise<Puzzle[]> {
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
    const stamp = `${r.createdAt}|${g.myColor}|${g.myRating}|${g.opponent}|${method}`;
    let hit = old.get(id);
    if (hit?.stamp !== stamp) {
      hit = { stamp, puzzles: [] };
      try {
        hit.puzzles = puzzlesFromGame(g, r, method);
      } catch {
        /* skip broken review */
      }
    }
    cache.set(id, hit);
    out.push(...hit.puzzles);
  });
  return out;
}
