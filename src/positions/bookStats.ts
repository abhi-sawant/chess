import type { GameFact } from '../db/gameFacts';
import type { BookLeave } from './answers';

/** Where the games of an opening leave the book, from `bookLeaves`. */

export interface BookExitRow {
  /** one of the games that left the book this way, the newest: its first `ply` moves are the way */
  gameId: string;
  /** the half-move that left the book */
  ply: number;
  mine: boolean;
  games: number;
  /** your score in them, percent (a draw is half) */
  pct: number;
}

export interface BookStats {
  games: number;
  /** games you left the book first in, and those your opponent did; in the rest nobody did by move 15 */
  me: number;
  opp: number;
  /** the move number you usually leave it at (median) */
  move?: number;
  /** the ways it was left more than once, most frequent first */
  exits: BookExitRow[];
}

/** `games`: the facts of the games asked about. */
export function bookStats(games: GameFact[], leaves: BookLeave[]): BookStats {
  const facts = new Map(games.map((g) => [g.id, g]));
  const out: BookStats = { games: games.length, me: 0, opp: 0, exits: [] };
  const mine: number[] = [];
  const groups = new Map<string, { row: BookExitRow; points: number; at: string }>();
  for (const { id, ply, from, to } of leaves) {
    const g = facts.get(id);
    if (!g?.myColor) continue;
    const own = (ply % 2 === 1) === (g.myColor === 'white');
    if (own) mine.push(Math.ceil(ply / 2));
    out[own ? 'me' : 'opp']++;
    const key = `${own}|${from}|${to}`;
    let e = groups.get(key);
    if (!e) groups.set(key, (e = { row: { gameId: id, ply, mine: own, games: 0, pct: 0 }, points: 0, at: g.playedAt }));
    e.row.games++;
    e.points += g.myResult === 'win' ? 1 : g.myResult === 'draw' ? 0.5 : 0;
    if (g.playedAt > e.at) {
      e.at = g.playedAt;
      Object.assign(e.row, { gameId: id, ply });
    }
  }
  mine.sort((a, b) => a - b);
  out.move = mine[mine.length >> 1];
  out.exits = [...groups.values()]
    .filter((e) => e.row.games > 1)
    .map(({ row, points }) => ({ ...row, pct: Math.round((points / row.games) * 100) }))
    .sort((a, b) => b.games - a.games);
  return out;
}
