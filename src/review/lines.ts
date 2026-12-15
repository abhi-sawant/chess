import { Chess } from 'chess.js';
import { uciToMove } from './buildReview';

export interface LineMove {
  uci: string;
  san: string;
  /** position after this move */
  fen: string;
  /** full-move number of this move */
  moveNo: number;
  color: 'w' | 'b';
}

/** Play a UCI line from a FEN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: string[], max = Infinity): LineMove[] {
  const out: LineMove[] = [];
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return out;
  }
  for (const uci of pv.slice(0, max)) {
    const color = c.turn();
    const moveNo = c.moveNumber();
    try {
      const m = c.move(uciToMove(uci));
      out.push({ uci, san: m.san, fen: c.fen(), moveNo, color });
    } catch {
      break;
    }
  }
  return out;
}

/** "14. Nxe5 dxe5 15. Qh5+" / "14... dxe5 15. Qh5+" */
export function formatLine(moves: LineMove[]): string {
  return moves.map((m, i) => `${moveLabel(m, i === 0)}${m.san}`).join(' ');
}

/** Move-number prefix for a move in a line: "14. " for white, "14... " for black when first in line, else "". */
export function moveLabel(m: Pick<LineMove, 'moveNo' | 'color'>, first: boolean): string {
  if (m.color === 'w') return `${m.moveNo}. `;
  return first ? `${m.moveNo}... ` : '';
}

/** Same position with the other side to move (for "show threat"); null when the side to move is in check. */
export function nullMoveFen(fen: string): string | null {
  try {
    const c = new Chess(fen);
    if (c.inCheck()) return null;
    const parts = fen.split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const next = parts.join(' ');
    new Chess(next); // validate
    return next;
  } catch {
    return null;
  }
}
