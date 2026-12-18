import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import { uciToMove } from '../moves';

/** Piece values for exchanges (the king can capture but is never captured). */
const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/**
 * Capture on `square` from `from`, if that is legal, and what it wins: the piece taken, plus the promotion when a pawn
 * takes onto the last rank (it becomes a queen, which is what the other side then takes back).
 */
function tryCapture(chess: Chess, from: Square, square: Square): number | undefined {
  try {
    const m = chess.move({ from, to: square, promotion: 'q' });
    if (!m.captured) {
      chess.undo();
      return undefined;
    }
    return VALUE[m.captured] + (m.promotion ? VALUE.q - VALUE.p : 0);
  } catch {
    return undefined;
  }
}

/** Squares of the side to move's pieces attacking `square`, cheapest first. */
function attackersOf(chess: Chess, square: Square, by: Color): Square[] {
  return chess.attackers(square, by).sort((a, b) => VALUE[chess.get(a)!.type] - VALUE[chess.get(b)!.type]);
}

/** The best the side to move can do by recapturing on `square` with its cheapest legal piece, or 0 by stopping. */
function recaptureGain(chess: Chess, square: Square): number {
  for (const from of attackersOf(chess, square, chess.turn())) {
    const won = tryCapture(chess, from, square);
    if (won === undefined) continue;
    const gain = won - recaptureGain(chess, square);
    chess.undo();
    return Math.max(0, gain);
  }
  return 0;
}

/**
 * What the side to move gains by starting the exchange on `square` with its best first capture, both sides then
 * recapturing with their cheapest piece and free to stop (static exchange evaluation, legal moves only).
 */
export function exchangeGain(chess: Chess, square: Square): number {
  let best = 0;
  for (const from of attackersOf(chess, square, chess.turn())) {
    const won = tryCapture(chess, from, square);
    if (won === undefined) continue;
    best = Math.max(best, won - recaptureGain(chess, square));
    chess.undo();
  }
  return best;
}

/**
 * The biggest material gain the side to move has by taking one of the other side's pieces (knight or more, never
 * pawns) through a static exchange, and the square of that piece.
 */
export function bestOffer(chess: Chess): { gain: number; square?: Square } {
  const me = chess.turn();
  const victim: Color = me === 'w' ? 'b' : 'w';
  let out: { gain: number; square?: Square } = { gain: 0 };
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== victim || sq.type === 'p' || sq.type === 'k') continue;
      if (!chess.isAttacked(sq.square, me)) continue;
      const gain = exchangeGain(chess, sq.square);
      if (gain > out.gain) out = { gain, square: sq.square };
    }
  }
  return out;
}

/** The same position with the other side to move (en passant dropped), or undefined if that is not a legal position. */
function passTurn(fen: string): Chess | undefined {
  const f = fen.split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  try {
    return new Chess(f.join(' '));
  } catch {
    return undefined;
  }
}

export interface Offer {
  /** material the opponent can win by exchange right after the move (0 if nothing of a knight's worth or more) */
  gain: number;
  /** what the opponent could already win the same way before the move (as if it were their turn) */
  gainBefore: number;
  /** the piece offered is the one that just moved */
  moved: boolean;
  /** value of what the move itself captured (an exchange offer is net of it) */
  captured: number;
  /** the mover was in check */
  inCheck: boolean;
}

/**
 * Does the move leave material for the taking? The test that research on Chess.com's Brilliant labels found behind
 * nearly all of them: after the move the opponent can capture a piece (knight or more) and come out ahead.
 * `gainBefore` is only worked out when there is an offer after the move.
 */
export function offerOf(fenBefore: string, uci: string): Offer {
  const chess = new Chess(fenBefore);
  const inCheck = chess.inCheck();
  let captured: number;
  try {
    const m = chess.move(uciToMove(uci));
    captured = m.captured ? VALUE[m.captured] : 0;
  } catch {
    return { gain: 0, gainBefore: 0, moved: false, captured: 0, inCheck };
  }
  const after = bestOffer(chess);
  if (after.gain <= 0) return { gain: 0, gainBefore: 0, moved: false, captured, inCheck };
  const passed = inCheck ? undefined : passTurn(fenBefore);
  return {
    gain: after.gain,
    gainBefore: passed ? bestOffer(passed).gain : 0,
    moved: after.square === uci.slice(2, 4),
    captured,
    inCheck,
  };
}
