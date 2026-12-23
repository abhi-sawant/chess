import type { GameFact } from '../db/gameFacts';
import type { MyReview } from '../stats/reviewInsights';
import type { Goal } from './play';

/** An endgame of the user's own where a win or a draw got away. */
export interface SpoiledEndgame {
  game: GameFact;
  /** the position to play from, before the move that spoiled it (plies played) */
  ply: number;
  goal: Goal;
}

export const spoiledId = (gameId: string, ply: number) => `${gameId}:${ply}`;

/** Newest first. Only games that ended worse than the endgame promised: the rest were put right. */
export function spoiledEndgames(rs: MyReview[]): SpoiledEndgame[] {
  return rs
    .flatMap((r) => {
      const s = r.color === 'w' ? r.fact.wSpoil : r.fact.bSpoil;
      if (!s || r.game.myResult === 'win' || (s.goal === 'draw' && r.game.myResult !== 'loss')) return [];
      return [{ game: r.game, ply: s.ply - 1, goal: s.goal }];
    })
    .sort((a, b) => (a.game.playedAt < b.game.playedAt ? 1 : -1));
}
