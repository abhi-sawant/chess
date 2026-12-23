import { Chess } from 'chess.js';
import type { OpeningInfo } from '../db/schema';
import { detectOpening, MAX_PLIES, openingAt } from '../openings/detectOpening';
import { familyOf, UNCLASSIFIED } from '../openings/family';

/** The chess.js internals the reading hooks into. Not public, so every use below has a fallback. */
interface Internals {
  _moveToSan?: (move: unknown, moves: unknown) => string;
  _incPositionCount?: () => void;
  _history?: { move: unknown }[];
}

/**
 * Reads a PGN and gives its moves and opening from that single replay. chess.js works out the exact SAN of every move
 * to find it, and visits every position, but keeps neither: `history()` and `detectOpening` would each play the game
 * again, and an import spends nearly all its time on this. Throws when the moves can't be read.
 */
export function replayPgn(pgn: string): { chess: Chess; moves: string[]; opening: OpeningInfo } {
  const chess = new Chess();
  const inner = chess as unknown as Internals;
  const moves: string[] = [];
  let opening = UNCLASSIFIED;
  let last: { move: unknown; san: string } | undefined;
  const { _moveToSan: toSan, _incPositionCount: count } = inner;
  if (toSan && count) {
    inner._moveToSan = (move, all) => {
      const san = toSan.call(chess, move, all);
      last = { move, san };
      return san;
    };
    inner._incPositionCount = () => {
      count.call(chess);
      // The last SAN worked out is that of the move just played, unless the file writes it in another notation (then
      // the count below doesn't add up).
      if (!last || inner._history?.at(-1)?.move !== last.move) return;
      moves.push(last.san);
      const hit = moves.length <= MAX_PLIES ? openingAt(chess.fen()) : undefined;
      if (hit) opening = { ...hit, family: familyOf(hit.name), plies: moves.length };
    };
  }
  chess.loadPgn(pgn);
  delete inner._moveToSan;
  delete inner._incPositionCount;
  if (moves.length && moves.length === (chess.moveNumber() - 1) * 2 + (chess.turn() === 'b' ? 1 : 0))
    return { chess, moves, opening };
  const played = chess.history();
  return { chess, moves: played, opening: detectOpening(played) };
}
