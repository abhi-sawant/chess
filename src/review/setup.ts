import { Chess, type Square } from 'chess.js';

/** A position being put together by hand on the analysis board. It may be incomplete or illegal while it is edited. */
export interface Setup {
  /** square -> FEN letter (uppercase is white) */
  pieces: Record<string, string>;
  turn: 'w' | 'b';
  /** the castling rights asked for, e.g. "KQkq"; only those the kings and rooks allow are used */
  castling: string;
  enPassant: string;
  halfMoves: number;
  moveNo: number;
}

const FILES = 'abcdefgh';

/** What has to stand where for each castling right. */
const CASTLING: Record<string, [string, string][]> = {
  K: [
    ['e1', 'K'],
    ['h1', 'R'],
  ],
  Q: [
    ['e1', 'K'],
    ['a1', 'R'],
  ],
  k: [
    ['e8', 'k'],
    ['h8', 'r'],
  ],
  q: [
    ['e8', 'k'],
    ['a8', 'r'],
  ],
};

export const canCastle = (pieces: Setup['pieces'], right: string) =>
  CASTLING[right].every(([sq, p]) => pieces[sq] === p);

export const emptySetup = (): Setup => ({
  pieces: {},
  turn: 'w',
  castling: '',
  enPassant: '-',
  halfMoves: 0,
  moveNo: 1,
});

/** Change the pieces. What depended on the last move (en passant, the move counter) no longer holds. */
export const withPieces = (s: Setup, pieces: Setup['pieces']): Setup => ({
  ...s,
  pieces,
  enPassant: '-',
  halfMoves: 0,
});

/** Read a FEN, also one with only the pieces; null if it isn't one. The position doesn't have to be legal. */
export function setupFromFen(fen: string): Setup | null {
  const [board, turn = 'w', castling = '-', enPassant = '-', half = '0', full = '1'] = fen
    .replace(/["“”'‘’`]/g, '')
    .trim()
    .split(/\s+/);
  const rows = board.split('/');
  if (rows.length !== 8 || !/^[wb]$/.test(turn) || !/^(-|[KQkq]+)$/.test(castling)) return null;
  const pieces: Setup['pieces'] = {};
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (/[1-8]/.test(ch)) f += Number(ch);
      else if (/[pnbrqk]/i.test(ch) && f < 8) pieces[FILES[f++] + (8 - r)] = ch;
      else return null;
    }
    if (f !== 8) return null;
  }
  return {
    pieces,
    turn: turn as 'w' | 'b',
    castling: castling === '-' ? '' : castling,
    enPassant: /^[a-h][36]$/.test(enPassant) ? enPassant : '-',
    halfMoves: Math.max(0, Math.floor(Number(half)) || 0),
    moveNo: Math.max(1, Math.floor(Number(full)) || 1),
  };
}

/** Only an en passant square right behind a pawn that can just have moved two squares. */
function enPassantOf(s: Setup): string {
  const file = s.enPassant[0];
  const [rank, pawnRank, pawn] = s.turn === 'w' ? ['6', '5', 'p'] : ['3', '4', 'P'];
  return s.enPassant[1] === rank && s.pieces[file + pawnRank] === pawn && !s.pieces[s.enPassant] ? s.enPassant : '-';
}

export function setupToFen(s: Setup): string {
  const rows: string[] = [];
  for (let rank = 8; rank >= 1; rank--) {
    let row = '';
    for (const f of FILES) row += s.pieces[f + rank] ?? '.';
    rows.push(row.replace(/\.+/g, (gap) => String(gap.length)));
  }
  const castling = [...'KQkq'].filter((c) => s.castling.includes(c) && canCastle(s.pieces, c)).join('');
  return [rows.join('/'), s.turn, castling || '-', enPassantOf(s), s.halfMoves, s.moveNo].join(' ');
}

/** The finished position, or why it can't be analysed. Stockfish can crash on impossible positions, so be strict. */
export function checkSetup(s: Setup): { fen: string; error?: undefined } | { fen?: undefined; error: string } {
  const squares = Object.entries(s.pieces);
  const count = (p: string) => squares.filter(([, x]) => x === p).length;
  if (count('K') !== 1 || count('k') !== 1) return { error: 'Each side needs exactly one king.' };
  if (squares.some(([sq, p]) => p.toLowerCase() === 'p' && /[18]$/.test(sq)))
    return { error: 'Pawns can’t stand on the first or last rank.' };
  for (const [name, pawn, mine] of [
    ['White', 'P', /[A-Z]/],
    ['Black', 'p', /[a-z]/],
  ] as const) {
    if (count(pawn) > 8) return { error: `${name} has more than 8 pawns.` };
    if (squares.filter(([, p]) => mine.test(p)).length > 16) return { error: `${name} has more than 16 pieces.` };
  }
  const at = (p: string) => squares.find(([, x]) => x === p)![0];
  const [wk, bk] = [at('K'), at('k')];
  if (Math.abs(wk.charCodeAt(0) - bk.charCodeAt(0)) <= 1 && Math.abs(Number(wk[1]) - Number(bk[1])) <= 1)
    return { error: 'The kings can’t stand next to each other.' };
  try {
    const c = new Chess(setupToFen(s));
    if (c.isAttacked((s.turn === 'w' ? bk : wk) as Square, s.turn)) {
      const [mover, other] = s.turn === 'w' ? ['White', 'Black'] : ['Black', 'White'];
      return { error: `${other} is in check, so it can’t be ${mover}’s move.` };
    }
    return { fen: c.fen() };
  } catch {
    return { error: 'This position isn’t possible.' };
  }
}
