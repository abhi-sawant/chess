import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';
import { nullMoveFen } from './lines';
import { exchangeGain } from './methods/offer';
import { materialDiff, uciToMove } from './moves';

/**
 * What a stored engine line proves about a move: the material it wins for good, and the tactic behind it. Everything here
 * is checked move by move on the line, and nothing is claimed that the line doesn't show: a false reason is worse than none.
 */

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export interface Target {
  piece: PieceSymbol;
  square: Square;
}

interface Step {
  m: Move;
  /** material for the side that starts the line, compared with before it */
  net: number;
}

/** A line from the first side to move (`side`), as far as it is legal. */
export interface Played {
  fen: string;
  side: Color;
  steps: Step[];
}

export function playLine(fen: string, pv: string[]): Played {
  const c = new Chess(fen);
  const side = c.turn();
  const base = materialDiff(c, side);
  const steps: Step[] = [];
  for (const uci of pv) {
    try {
      const m = c.move(uciToMove(uci));
      if (m.captured === 'k') break; // not a legal position to start from
      steps.push({ m, net: materialDiff(c, side) - base });
    } catch {
      break;
    }
  }
  return { fen, side, steps };
}

const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');

/** The biggest gain the side to move has by one exchange anywhere, pawns included. */
function bestExchange(c: Chess): number {
  let best = 0;
  const foe = other(c.turn());
  for (const row of c.board())
    for (const sq of row)
      if (sq && sq.color === foe && sq.type !== 'k' && c.isAttacked(sq.square, c.turn()))
        best = Math.max(best, exchangeGain(c, sq.square));
  return best;
}

/** After step i nothing is being taken back: the line goes on with something else than a capture on the same square. */
const settled = ({ steps }: Played, i: number) =>
  !steps[i].m.captured || (i + 1 < steps.length && !(steps[i + 1].m.captured && steps[i + 1].m.to === steps[i].m.to));

export interface Outcome {
  /** material the side that starts the line is up (or down, negative) at its end */
  net: number;
  /** the step from which on it never gets better for the side that loses it; -1 when nothing changed */
  at: number;
  lost: PieceSymbol[];
  won: PieceSymbol[];
}

/**
 * How the line ends in material, or null when it stops in the middle of something: on a capture that can be answered, or
 * with the losing side able to win some of it back.
 */
export function outcome(line: Played): Outcome | null {
  const { steps, side } = line;
  const last = steps.at(-1);
  if (!last) return null;
  const { net } = last;
  const c = new Chess(last.m.after);
  if (net && !c.isGameOver() && net > 0 !== (c.turn() === side) && bestExchange(c) > 0) return null;
  if (net && last.m.captured && !c.isGameOver() && exchangeGain(c, last.m.to) > 0) return null;
  const out: Outcome = { net, at: -1, lost: [], won: [] };
  const promoted = new Set<string>();
  steps.forEach(({ m }) => {
    if (m.captured) (m.color === side ? out.won : out.lost).push(promoted.delete(m.to) ? 'p' : m.captured);
    if (promoted.delete(m.from) || m.promotion) promoted.add(m.to);
  });
  if (!net) return out;
  const as = net > 0 ? 1 : -1;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (settled(line, i) && steps[i].net * as < net * as) break;
    // the capture (or promotion) by the winning side that made the difference
    if ((steps[i].m.color === side) === net > 0 && (steps[i].m.captured || steps[i].m.promotion)) out.at = i;
  }
  return out.at < 0 ? null : out;
}

/** Pieces traded off against each other: what one side is really down and has for it. */
export function traded(lost: PieceSymbol[], won: PieceSymbol[]): { down: PieceSymbol[]; up: PieceSymbol[] } {
  const down = [...lost];
  const up: PieceSymbol[] = [];
  const minor = (p: PieceSymbol) => p === 'n' || p === 'b';
  for (const p of won) {
    const i = down.indexOf(p);
    if (i >= 0) down.splice(i, 1);
    else up.push(p);
  }
  // a bishop for a knight is an even trade
  for (const p of up.filter(minor)) {
    const i = down.findIndex(minor);
    if (i < 0) break;
    down.splice(i, 1);
    up.splice(up.indexOf(p), 1);
  }
  return { down, up };
}

export type MotifKind = 'fork' | 'pin' | 'discovered' | 'trapped';

export interface Motif {
  kind: MotifKind;
  /** the move that does it, and its place in the line; -1 for a pin that was there before the line */
  san: string;
  at: number;
  /** what it wins, then for a fork the other pieces attacked, for a pin the piece behind */
  targets: Target[];
}

/** Opponent pieces worth attacking that the piece on `from` attacks: the king, a more valuable piece, an undefended one. */
function attacked(c: Chess, from: Square, me: Color): Target[] {
  const mine = VALUE[c.get(from)!.type];
  const out: Target[] = [];
  for (const row of c.board())
    for (const sq of row) {
      if (!sq || sq.color === me || sq.type === 'p') continue;
      if (!c.attackers(sq.square, me).includes(from)) continue;
      if (sq.type === 'k' || VALUE[sq.type] > mine || c.attackers(sq.square, sq.color).length === 0)
        out.push({ piece: sq.type, square: sq.square });
    }
  return out;
}

const file = (s: Square) => s.charCodeAt(0) - 97;
const rank = (s: Square) => Number(s[1]) - 1;

/** What stands behind `square` seen from a line piece on `from` that attacks it, if anything. */
function behind(c: Chess, from: Square, square: Square): Target | undefined {
  const df = Math.sign(file(square) - file(from));
  const dr = Math.sign(rank(square) - rank(from));
  for (let f = file(square) + df, r = rank(square) + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
    const at = (String.fromCharCode(97 + f) + (r + 1)) as Square;
    const p = c.get(at);
    if (p) return { piece: p.type, square: at };
  }
  return undefined;
}

/** The piece on `square` can't leave the line of the king: some attacker behind it is a line piece, and its moves are few. */
function pinnedToKing(c: Chess, square: Square): Target | undefined {
  const p = c.get(square);
  if (!p || p.type === 'k' || p.color !== c.turn() || c.inCheck()) return undefined;
  for (const from of c.attackers(square, other(p.color))) {
    if (!'brq'.includes(c.get(from)!.type)) continue;
    const back = behind(c, from, square);
    if (back?.piece !== 'k' || c.get(back.square)!.color !== p.color) continue;
    // it can't step out of the way at all, not even to take the attacker
    if (!c.moves({ square }).length) return back;
  }
  return undefined;
}

/** Every move of the attacked piece on `square` loses it (or most of it) as well. The side to move owns it. */
function trapped(c: Chess, square: Square): boolean {
  const p = c.get(square);
  if (!p || p.type === 'p' || p.type === 'k' || c.inCheck()) return false;
  const moves = c.moves({ square, verbose: true });
  if (!moves.length) return false;
  return moves.every((m) => {
    c.move(m);
    const loss = exchangeGain(c, m.to) - (m.captured ? VALUE[m.captured] : 0);
    c.undo();
    return loss >= 2;
  });
}

/**
 * The tactic that wins the piece a line is about. `end.at` is the capture that decides it: a move of the same side before
 * it, with the opponent to answer in between, must have forked, pinned, trapped or uncovered the piece that is then taken.
 */
export function motifOf({ fen, steps }: Played, end: Outcome): Motif | null {
  const take = steps[end.at]?.m;
  const set = steps[end.at - 2]?.m;
  if (!take?.captured || take.captured === 'p' || !set) return null;
  // the piece has to be what was lost, not one side of a trade or a small part of a bigger loss
  const { down } = end.net < 0 ? traded(end.lost, end.won) : traded(end.won, end.lost);
  if (!down.some((p) => VALUE[p] === VALUE[take.captured!]) || VALUE[take.captured] < Math.abs(end.net) - 1)
    return null;
  const me = take.color;
  const { to: square, from } = take;
  const hit: Target = { piece: take.captured, square };
  // how long it had stood there: not a piece that came to block or to take back
  let since = end.at;
  while (since > 0 && steps[since - 1].m.to !== square && steps[since - 1].m.from !== square) since--;
  const setAt = end.at - 2;
  if (since > setAt + 1) return null;
  const found = (kind: MotifKind, at: number, others: Target[] = []): Motif => ({
    kind,
    san: at < 0 ? '' : steps[at].m.san,
    at,
    targets: [hit, ...others],
  });

  const c = new Chess(set.after);
  if (from === set.to) {
    const targets = attacked(c, from, me);
    if (targets.length >= 2 && targets.some((t) => t.square === square))
      return found(
        'fork',
        setAt,
        targets.filter((t) => t.square !== square),
      );
  }
  // the piece that moved uncovered the one that takes
  if (from !== set.to && lineCrosses(from, square, set.from) && c.attackers(square, me).includes(from)) {
    const before = new Chess(set.before);
    const piece = before.get(from);
    if (piece && 'brq'.includes(piece.type) && !before.attackers(square, me).includes(from))
      return found('discovered', setAt);
  }

  // a pin or a trap may be older than the last move: name the move that made it
  const oldest = (holds: (c: Chess) => boolean): number => {
    let at = -1;
    for (let i = setAt; i >= Math.max(0, since - 1) && holds(new Chess(steps[i].m.after)); i -= 2) at = i;
    return at;
  };
  const back = pinnedToKing(c, square);
  if (back) {
    const at = oldest((x) => !!pinnedToKing(x, square));
    // was it pinned already before the line's first move by that side?
    const older = at === 0 ? nullMoveFen(fen) : at === 1 ? fen : null;
    return found('pin', older && pinnedToKing(new Chess(older), square) ? -1 : at, [back]);
  }
  const caught = (x: Chess) => exchangeGain(asOther(x), square) >= 2 && trapped(x, square);
  return caught(c) ? found('trapped', oldest(caught)) : null;
}

/** `mid` lies between two squares on one line. */
function lineCrosses(a: Square, b: Square, mid: Square): boolean {
  const cross = (file(b) - file(a)) * (rank(mid) - rank(a)) - (rank(b) - rank(a)) * (file(mid) - file(a));
  const within = (x: number, y: number, z: number) => Math.min(x, y) <= z && z <= Math.max(x, y);
  return cross === 0 && within(file(a), file(b), file(mid)) && within(rank(a), rank(b), rank(mid));
}

/** The position with the other side to move; itself where that isn't possible (in check). */
function asOther(c: Chess): Chess {
  const fen = nullMoveFen(c.fen());
  return fen ? new Chess(fen) : c;
}

/** Is the last move of the line a mate by a rook or queen along the king's own back rank, behind its own pieces? */
export function backRankMate({ steps }: Played): boolean {
  const last = steps.at(-1)?.m;
  if (!last?.san.endsWith('#')) return false;
  const c = new Chess(last.after);
  const loser = c.turn();
  const home = loser === 'w' ? '1' : '8';
  const king = c.findPiece({ type: 'k', color: loser })[0];
  const piece = last.promotion ?? last.piece;
  if (king[1] !== home || last.to[1] !== home || (piece !== 'r' && piece !== 'q')) return false;
  // the squares in front of it are taken by its own pieces
  const up = loser === 'w' ? '2' : '7';
  const front = [-1, 0, 1].map((d) => file(king) + d).filter((f) => f >= 0 && f < 8);
  return front.every((f) => c.get((String.fromCharCode(97 + f) + up) as Square)?.color === loser);
}

const matesNow = (c: Chess) => c.moves().some((san) => san.endsWith('#'));

/** Can the side to move win at least a minor piece's worth on `square`, whatever the other side then takes? */
function winsPiece(c: Chess, square: Square): boolean {
  const target = c.get(square);
  if (!target || exchangeGain(c, square) < 2) return false;
  return c.attackers(square, c.turn()).some((from) => {
    try {
      c.move({ from, to: square, promotion: 'q' });
    } catch {
      return false; // pinned
    }
    const ok = VALUE[target.type] - bestExchange(c) >= 2 && !matesNow(c);
    c.undo();
    return ok;
  });
}

export interface Threat {
  san: string;
  /** what it threatens to take; undefined for checkmate */
  target?: Target;
}

/** The new threats a quiet move makes, as if the other side passed. */
function threatsOf(fen: string, uci: string): Threat[] {
  const before = new Chess(fen);
  const me = before.turn();
  const c = new Chess(fen);
  let m: Move;
  try {
    m = c.move(uciToMove(uci));
  } catch {
    return [];
  }
  const passed = nullMoveFen(m.after);
  // not a check or a capture, and the piece can't simply be taken
  if (m.captured || m.promotion || !passed || exchangeGain(c, m.to) > 0) return [];
  const next = new Chess(passed);
  if (matesNow(next)) return matesNow(before) ? [] : [{ san: m.san }];
  const out: Threat[] = [];
  for (const row of next.board())
    for (const sq of row) {
      if (!sq || sq.color === me || sq.type === 'p' || sq.type === 'k') continue;
      if (!next.isAttacked(sq.square, me)) continue;
      if (exchangeGain(before, sq.square) >= 2 || !winsPiece(next, sq.square)) continue;
      // a piece that can take back is being offered a trade
      if (next.attackers(m.to, sq.color).includes(sq.square)) continue;
      out.push({ san: m.san, target: { piece: sq.type, square: sq.square } });
    }
  return out.sort((a, b) => VALUE[b.target!.piece] - VALUE[a.target!.piece]);
}

/**
 * The threat that a line's first move makes, when the line shows it is one: the answer in the line deals with it, or it is
 * carried out next. `otherwise`: positions the same move could have been played from, had the mistake not been made; a
 * threat it makes there too explains nothing.
 */
export function lineThreat(fen: string, pv: string[], otherwise?: { fen: string; uci: string }): Threat | null {
  const [first, answer, then] = pv;
  if (!first || !answer) return null;
  const same = otherwise ? threatsOf(otherwise.fen, otherwise.uci) : [];
  const c = new Chess(fen);
  let reply: Move;
  try {
    c.move(uciToMove(first));
    reply = c.move(uciToMove(answer));
  } catch {
    return null;
  }
  for (const t of threatsOf(fen, first)) {
    if (same.some((x) => x.target?.square === t.target?.square && x.target?.piece === t.target?.piece)) continue;
    if (!t.target) {
      if (!matesNow(c)) return t;
      continue;
    }
    const { square } = t.target;
    // a counter-attack doesn't answer the threat: then the line has to carry it out
    if (reply.from === square || !winsPiece(c, square)) {
      if (!reply.captured) return t;
    } else if (then?.slice(2, 4) === square) return t;
  }
  return null;
}
