/**
 * Replays SAN moves far faster than chess.js (which works out every legal move to read one), for jobs over the whole
 * library: the position index and the facts about castling, queens and endgames. It trusts the moves: they were written
 * by chess.js when the game was imported.
 */

/** A piece: 1-6 for White's pawn, knight, bishop, rook, queen and king, 9-14 for Black's; 0 for an empty square. */
export const P = 1;
export const N = 2;
export const B = 3;
export const R = 4;
export const Q = 5;
const K = 6;
export const BLACK = 8;
const PIECE: Record<string, number> = { P, N, B, R, Q, K };

const KNIGHT = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const STRAIGHT = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAGONAL = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const ROYAL = [...STRAIGHT, ...DIAGONAL];
const STEPS: Record<number, number[][]> = { [N]: KNIGHT, [B]: DIAGONAL, [R]: STRAIGHT, [Q]: ROYAL, [K]: ROYAL };
const SLIDES = (piece: number) => piece === B || piece === R || piece === Q;

/** Zobrist numbers from a fixed seed: the keys are stored, so they must never change (INDEX_VERSION in positionIndex.ts). */
const RANDOM = (() => {
  let a = 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  return Uint32Array.from({ length: 16 * 64 + 1 + 4 + 8 }, next);
})();
const TURN = 16 * 64;
const CASTLE = TURN + 1;
const EP = CASTLE + 4;

/** The castling right (bit) that is gone once something moves from or to a square; a1 is 0, h8 is 63. */
const RIGHTS: Record<number, number> = { 0: 2, 4: 3, 7: 1, 56: 8, 60: 12, 63: 4 };

export class SanBoard {
  sq = new Uint8Array(64);
  black = false;
  /** 1 K, 2 Q, 4 k, 8 q */
  castle = 0;
  /** the square a pawn has just jumped over, when it can really be taken there; else -1 */
  ep = -1;
  /** how many of each piece are on the board, by its number */
  count = new Uint8Array(16);
  /** the piece the last move took; 0 for none */
  taken = 0;
  private hash = 0;

  constructor(fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -') {
    const [rows, turn, rights, ep] = fen.split(' ');
    rows.split('/').forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (ch >= '1' && ch <= '8') f += Number(ch);
        else this.put((7 - i) * 8 + f++, PIECE[ch.toUpperCase()] | (ch === ch.toUpperCase() ? 0 : BLACK));
      }
    });
    if (turn === 'b') this.pass();
    'KQkq'.split('').forEach((c, i) => {
      if (rights?.includes(c)) this.castle |= 1 << i;
    });
    if (ep && ep !== '-') this.setEp(square(ep));
  }

  /** The position as a number from 1 to 2^32 - 1: pieces, side to move, castling rights and en passant. */
  get key(): number {
    let h = this.hash;
    for (let i = 0; i < 4; i++) if (this.castle & (1 << i)) h ^= RANDOM[CASTLE + i];
    if (this.ep >= 0) h ^= RANDOM[EP + (this.ep & 7)];
    return h >>> 0 || 1;
  }

  copy(): SanBoard {
    const c = Object.create(SanBoard.prototype) as SanBoard;
    return Object.assign(c, this, { sq: this.sq.slice(), count: this.count.slice() });
  }

  private put(at: number, piece: number) {
    const old = this.sq[at];
    if (old) {
      this.hash ^= RANDOM[old * 64 + at];
      this.count[old]--;
    }
    this.sq[at] = piece;
    if (piece) {
      this.hash ^= RANDOM[piece * 64 + at];
      this.count[piece]++;
    }
  }

  private pass() {
    this.black = !this.black;
    this.hash ^= RANDOM[TURN];
  }

  private setEp(at: number) {
    // only when a pawn can take there without leaving its king in check, as chess.js writes it in a FEN
    const mine = this.black ? P | BLACK : P;
    const from = at + (this.black ? 8 : -8);
    this.ep = [-1, 1].some((d) => {
      const f = (at & 7) + d;
      return f >= 0 && f < 8 && this.sq[from + d] === mine && this.safe(from + d, at, true);
    })
      ? at
      : -1;
  }

  /** Whether the side to move is not in check after its piece went from `from` to `to`. */
  private safe(from: number, to: number, ep = false): boolean {
    const { sq } = this;
    const [piece, taken] = [sq[from], sq[to]];
    const passed = to + (this.black ? 8 : -8);
    const pawn = sq[passed];
    sq[from] = 0;
    sq[to] = piece;
    if (ep) sq[passed] = 0;
    const king = sq.indexOf(this.black ? K | BLACK : K);
    const ok = king < 0 || !this.attacked(king, !this.black);
    if (ep) sq[passed] = pawn;
    sq[from] = piece;
    sq[to] = taken;
    return ok;
  }

  private attacked(at: number, byBlack: boolean): boolean {
    const side = byBlack ? BLACK : 0;
    const [f, r] = [at & 7, at >> 3];
    const on = (df: number, dr: number) =>
      f + df >= 0 && f + df < 8 && r + dr >= 0 && r + dr < 8 ? this.sq[(r + dr) * 8 + f + df] : 0;
    const back = byBlack ? 1 : -1;
    if (on(-1, back) === (P | side) || on(1, back) === (P | side)) return true;
    if (KNIGHT.some(([a, b]) => on(a, b) === (N | side)) || ROYAL.some(([a, b]) => on(a, b) === (K | side)))
      return true;
    const hit = (steps: number[][], piece: number) =>
      steps.some(([a, b]) => {
        const p = this.first(f, r, a, b);
        return p >= 0 && (this.sq[p] === (piece | side) || this.sq[p] === (Q | side));
      });
    return hit(DIAGONAL, B) || hit(STRAIGHT, R);
  }

  /** The first occupied square from (f, r) in one direction, or -1. */
  private first(f: number, r: number, df: number, dr: number): number {
    for (f += df, r += dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr)
      if (this.sq[r * 8 + f]) return r * 8 + f;
    return -1;
  }

  /** Where the piece that goes to `to` comes from; `hint` is what the move says about it ("b", "1", "b1"). */
  private origin(piece: number, to: number, hint: string): number {
    const code = this.black ? piece | BLACK : piece;
    const [f, r] = [to & 7, to >> 3];
    const found: number[] = [];
    for (const [df, dr] of STEPS[piece]) {
      let at = -1;
      if (SLIDES(piece)) at = this.first(f, r, df, dr);
      else if (f + df >= 0 && f + df < 8 && r + dr >= 0 && r + dr < 8) at = (r + dr) * 8 + f + df;
      if (at < 0 || this.sq[at] !== code) continue;
      if ([...hint].every((h) => (h >= 'a' ? (at & 7) === h.charCodeAt(0) - 97 : at >> 3 === Number(h) - 1)))
        found.push(at);
    }
    // the move names no square when the other piece could not have moved: it is pinned
    return found.length < 2 ? (found[0] ?? -1) : (found.find((at) => this.safe(at, to)) ?? -1);
  }

  /** Plays a move; false when it can't be played here, and the board is then of no more use. */
  play(san: string): boolean {
    const { sq, black } = this;
    const side = black ? BLACK : 0;
    this.taken = 0;
    if (san.startsWith('O-O')) {
      const home = black ? 56 : 0;
      const long = san.startsWith('O-O-O');
      const rook = home + (long ? 0 : 7);
      if (sq[home + 4] !== (K | side) || sq[rook] !== (R | side)) return false;
      this.put(home + 4, 0);
      this.put(rook, 0);
      this.put(home + (long ? 2 : 6), K | side);
      this.put(home + (long ? 3 : 5), R | side);
      this.castle &= black ? 3 : 12;
      this.ep = -1;
      this.pass();
      return true;
    }
    const m = /^([NBRQK]?)([a-h]?[1-8]?)x?([a-h][1-8])(?:=([NBRQ]))?/.exec(san);
    if (!m) return false;
    const to = square(m[3]);
    const piece = m[1] ? PIECE[m[1]] : P;
    const down = black ? 8 : -8;
    let from: number;
    if (piece !== P) from = this.origin(piece, to, m[2]);
    else if (m[2]) from = to + down + m[2].charCodeAt(0) - 97 - (to & 7);
    else from = sq[to + down] ? to + down : to + 2 * down;
    if (from < 0 || sq[from] !== (piece | side) || (sq[to] && (sq[to] & BLACK) === side)) return false;
    this.taken = sq[to];
    if (piece === P && m[2] && !this.taken) {
      this.taken = sq[to + down];
      this.put(to + down, 0);
    }
    this.put(from, 0);
    this.put(to, (m[4] ? PIECE[m[4]] : piece) | side);
    this.castle &= ~((RIGHTS[from] ?? 0) | (RIGHTS[to] ?? 0));
    this.pass();
    this.ep = -1;
    if (piece === P && Math.abs(to - from) === 16) this.setEp((from + to) / 2);
    return true;
  }
}

const square = (name: string) => (Number(name[1]) - 1) * 8 + name.charCodeAt(0) - 97;

/** The key of a position given as a FEN or an EPD. */
export const keyOf = (fen: string) => new SanBoard(fen).key;
