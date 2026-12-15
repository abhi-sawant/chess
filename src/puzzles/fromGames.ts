// Puzzles made from the owner's own reviewed games: each mistake, miss or blunder becomes
// "find the better move", set up by the opponent's previous move.
import type { Game } from '../db/schema';
import { buildReview } from '../review/buildReview';
import { judgeAttempt } from '../review/retry';
import type { StoredReview } from '../review/types';
import type { Puzzle } from './types';

const KINDS = new Set(['mistake', 'miss', 'blunder']);

export function puzzlesFromGame(
  game: Pick<Game, 'id' | 'moves' | 'opening' | 'myColor' | 'myRating' | 'playedAt'>,
  stored: Pick<StoredReview, 'plies'>,
): Puzzle[] {
  if (!game.myColor) return [];
  const me = game.myColor === 'white' ? 'w' : 'b';
  const review = buildReview(game, stored.plies);
  const out: Puzzle[] = [];
  for (const m of review.moves) {
    if (m.color !== me || !KINDS.has(m.cls) || !m.bestUci || m.ply < 2) continue;
    const prev = review.moves[m.ply - 2];
    if (!prev) continue;
    const alsoOk = m.alternatives.map((a) => a.uci).filter((u) => u !== m.bestUci && judgeAttempt(m, u) === 'best');
    out.push({
      id: `g-${game.id}-${m.ply}`,
      fen: prev.fenBefore,
      moves: [prev.uci, m.bestUci],
      rating: game.myRating ?? 1500,
      rd: 0,
      popularity: 0,
      plays: 0,
      themes: ['mine', m.cls, m.ply <= 20 ? 'opening' : 'middlegame'],
      openings: game.opening.family ? [game.opening.family.replace(/ /g, '_')] : [],
      source: 'mine',
      gameId: game.id,
      ply: m.ply,
      alsoOk,
    });
  }
  return out;
}
