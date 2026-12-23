import { B, BLACK, N, P, Q, R, SanBoard } from '../positions/sanBoard';

/** What kind of endgame was on the board: the pieces left besides kings and pawns, both sides together. */
export type Endgame = 'pawn' | 'rook' | 'minor' | 'mixed' | 'queen';

/** How a game went, from its moves alone, so also for games without a review. */
export interface ShapeFact {
  /** the side White and Black castled to */
  w?: 'k' | 'q';
  b?: 'k' | 'q';
  /** the half-move that took the last queen off the board; a promotion puts one back */
  q?: number;
  /** the endgame that was on the board the longest */
  e?: Endgame;
}

/** Most pieces (without pawns and king) a side may have left in an endgame. */
const PIECES = 2;
/** Half-moves an endgame has to last: less is an exchange on its way to something else. */
const LASTS = 6;

const MINOR = [N, B];
const pieces = (c: Uint8Array, side: number) => c[N | side] + c[B | side] + c[R | side] + c[Q | side];
const both = (c: Uint8Array, kinds: number[]) => kinds.reduce((n, k) => n + c[k] + c[k | BLACK], 0);

export function endgameOf(count: Uint8Array): Endgame | undefined {
  if (pieces(count, 0) > PIECES || pieces(count, BLACK) > PIECES) return undefined;
  if (both(count, [Q])) return 'queen';
  const rooks = both(count, [R]);
  const minors = both(count, MINOR);
  if (rooks && minors) return 'mixed';
  if (rooks) return 'rook';
  if (minors) return 'minor';
  return both(count, [P]) ? 'pawn' : undefined;
}

/** Undefined when the moves can't be played. */
export function shapeFact(moves: string[] | undefined): ShapeFact | undefined {
  if (!moves?.length) return undefined;
  const board = new SanBoard();
  const out: ShapeFact = {};
  const lasted = new Map<Endgame, number>();
  for (const [i, san] of moves.entries()) {
    if (!board.play(san)) return undefined;
    if (san.startsWith('O-O')) out[i % 2 ? 'b' : 'w'] = san.startsWith('O-O-O') ? 'q' : 'k';
    const queens = both(board.count, [Q]);
    if (queens) out.q = undefined;
    else out.q ??= i + 1;
    const e = endgameOf(board.count);
    if (e) lasted.set(e, (lasted.get(e) ?? 0) + 1);
  }
  const [longest] = [...lasted].sort((a, b) => b[1] - a[1]);
  if (longest?.[1] >= LASTS) out.e = longest[0];
  return out;
}
