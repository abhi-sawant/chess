// What the engine's stored line says about a puzzle from the user's own game: how far it goes on with one clear answer,
// and which simple motifs are in it. Only the first position was analysed, so everything after it is judged by rules.
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { PlyAnalysis } from '../review/types';

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
/** solver's moves in a puzzle at most */
const MAX_MOVES = 4;
/** a follow-up capture must win this much, and this much more than any other capture */
const WINS = 2;

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

const play = (c: Chess, uci: string): Move | undefined => {
  try {
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return undefined;
  }
};

/** Material `side` (to move) can win by exchanging on `sq`, where a piece worth `on` stands. */
function exchange(c: Chess, sq: Square, side: Color, on: number): number {
  const men = (s: Color) =>
    c
      .attackers(sq, s)
      .map((from) => VALUE[c.get(from)!.type])
      .sort((a, b) => a - b);
  const left = { w: men('w'), b: men('b') };
  // both sides take with their cheapest piece, or stop when that would lose material
  const take = (s: Color, value: number): number => {
    const v = left[s].shift();
    if (v === undefined || (v === VALUE.k && left[other(s)].length)) return 0; // a king can't take a guarded piece
    return Math.max(0, value - take(other(s), v));
  };
  return take(side, on);
}

const gross = (m: Move) => (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - VALUE.p : 0);

/** Material a capture or promotion wins once the opponent has taken back what they can. */
function winsBy(m: Move): number {
  const gain = gross(m);
  if (!gain) return 0;
  return gain - exchange(new Chess(m.after), m.to, other(m.color), VALUE[m.promotion ?? m.piece]);
}

/** Is this the one move to find here: mate, or a capture that wins clearly more than any other? */
function clearlyBest(c: Chess, uci: string): boolean {
  const after = new Chess(c.fen());
  const m = play(after, uci);
  if (!m) return false;
  if (after.isCheckmate()) return true; // any other mate is accepted too (solve.ts)
  const gain = winsBy(m);
  if (gain < WINS) return false;
  return c
    .moves({ verbose: true })
    .filter((o) => o.lan !== m.lan && gross(o) + WINS > gain)
    .every((o) => winsBy(o) + WINS <= gain);
}

/**
 * The moves to solve in the position `before`: the engine's best move, and what follows in its line as long as the
 * next move of yours is clearly best. `single`: only the first move, when others there are just as good (a longer
 * line would call those wrong).
 */
export function solveLine(before: PlyAnalysis, single: boolean): string[] {
  const pv = before.lines[0]?.pv ?? [];
  const best = pv.slice(0, 1);
  if (single || !best.length) return best;
  const c = new Chess(before.fen);
  if (!play(c, pv[0])) return best;
  let end = 1;
  for (let i = 1; i + 1 < pv.length && end < MAX_MOVES * 2 - 1; i += 2) {
    if (!play(c, pv[i]) || !clearlyBest(c, pv[i + 1]) || !play(c, pv[i + 1])) break;
    end = i + 2;
  }
  return pv.slice(0, end);
}

/** After a move: does the piece that moved attack two things worth taking? */
function forks(m: Move): boolean {
  const c = new Chess(m.after);
  const me = m.color;
  const mine = VALUE[m.promotion ?? m.piece];
  if (m.piece === 'k' || exchange(c, m.to, other(me), mine) > 0) return false;
  let n = 0;
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.color === me || p.type === 'p' || !c.attackers(p.square, me).includes(m.to)) continue;
      if (p.type === 'k' || VALUE[p.type] > mine || !c.attackers(p.square, other(me)).length) n++;
    }
  return n >= 2;
}

function backRank(m: Move, c: Chess): boolean {
  const king = c.findPiece({ type: 'k', color: other(m.color) })[0];
  const home = m.color === 'w' ? '8' : '1';
  if (!king || king[1] !== home || m.to[1] !== home || !['r', 'q'].includes(m.promotion ?? m.piece)) return false;
  const next = m.color === 'w' ? '7' : '2';
  return ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
    .filter((f) => Math.abs(f.charCodeAt(0) - king.charCodeAt(0)) <= 1)
    .some((f) => c.get(`${f}${next}` as Square)?.color === other(m.color));
}

/** Theme keys of the lichess database (puzzles/themes.ts) that surely apply to this line, its length first. */
export function lineThemes(fen: string, line: string[]): string[] {
  const c = new Chess(fen);
  const moves = Math.ceil(line.length / 2);
  const out = new Set([moves === 1 ? 'oneMove' : moves === 2 ? 'short' : moves === 3 ? 'long' : 'veryLong']);
  for (const [i, uci] of line.entries()) {
    const free = i === 0 && !c.attackers(uci.slice(2, 4) as Square, other(c.turn())).length;
    const m = play(c, uci);
    if (!m) break;
    if (i % 2) continue; // the opponent's
    if (free && m.captured && m.captured !== 'p') out.add('hangingPiece');
    if (m.promotion) out.add(m.promotion === 'q' ? 'promotion' : 'underPromotion');
    if (m.isEnPassant()) out.add('enPassant');
    if (m.isKingsideCastle() || m.isQueensideCastle()) out.add('castling');
    if (c.isCheck()) {
      const king = c.findPiece({ type: 'k', color: c.turn() })[0];
      const by = c.attackers(king, m.color);
      if (by.length > 1) out.add('doubleCheck');
      if (by.some((s) => s !== m.to) && !m.isKingsideCastle() && !m.isQueensideCastle()) out.add('discoveredCheck');
    }
    if (c.isCheckmate()) {
      out.add('mate').add(`mateIn${Math.min(5, moves)}`);
      if (backRank(m, c)) out.add('backRankMate');
    } else if (forks(m)) out.add('fork');
  }
  return [...out];
}
