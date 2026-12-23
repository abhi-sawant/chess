// Training to see ahead: the board stays up to two moves (four half-moves) behind the puzzle, and the moves since are
// only written down.
import { Chess, type Square } from 'chess.js';
import { pvToSan, type LineMove } from '../review/lines';
import type { Puzzle } from './types';

const BEHIND = 4;

/**
 * What the board shows after `ply` moves of the puzzle, and the moves from there on. A puzzle from the database starts
 * with the opponent's last move, so at first the board can only be that one move behind; own games go back further.
 */
export function behind(p: Puzzle, ply: number): { fen: string; last?: string; moves: LineMove[] } {
  const start = p.before?.fen ?? p.fen;
  const line = pvToSan(start, [...(p.before?.moves ?? []), ...p.moves.slice(0, ply)]);
  const at = Math.max(0, line.length - BEHIND);
  return { fen: line[at - 1]?.fen ?? start, last: line[at - 1]?.uci, moves: line.slice(at) };
}

/**
 * The move between two squares picked on a board that shows an older position: undefined when there is none, and
 * without its last letter when a pawn promotes.
 */
export function pickedMove(fen: string, from: string, to: string): { uci: string; promotes: boolean } | undefined {
  const m = new Chess(fen).moves({ square: from as Square, verbose: true }).find((x) => x.to === to);
  return m && { uci: from + to, promotes: Boolean(m.promotion) };
}
