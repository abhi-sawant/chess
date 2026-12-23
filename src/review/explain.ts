import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { materialDiff, uciToMove } from './buildReview';
import { exchangeGain } from './methods/offer';
import type { MoveReview, Score } from './types';

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** Mate distance for the mover: positive = mover mates in N, negative = mover gets mated in N. */
export function moverMate(s: Score | undefined, color: 'w' | 'b'): number | undefined {
  if (s?.mate === undefined || s.mate === 0) return undefined;
  return color === 'w' ? s.mate : -s.mate;
}

/** What a line of moves does to the material, for one side. */
export interface LineMaterial {
  /** net material change in points (promotions count) */
  swing: number;
  /** the side's pieces captured along the line, and the ones it captured; a promoted piece counts as a pawn */
  lost: PieceSymbol[];
  won: PieceSymbol[];
}

/**
 * Plays `pv` from `fen` and adds up the captures for `mover`: walks up to 6 plies and keeps going while captures
 * continue (max 10), so a trade is not counted halfway.
 */
export function lineMaterial(fen: string, pv: string[], mover: 'w' | 'b'): LineMaterial {
  const out: LineMaterial = { swing: 0, lost: [], won: [] };
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return out;
  }
  const base = materialDiff(c, mover);
  const promoted = new Set<string>();
  for (let i = 0; i < Math.min(pv.length, 10); i++) {
    let m: Move;
    try {
      m = c.move(uciToMove(pv[i]));
    } catch {
      break;
    }
    if (m.captured) (m.color === mover ? out.won : out.lost).push(promoted.delete(m.to) ? 'p' : m.captured);
    if (promoted.delete(m.from) || m.promotion) promoted.add(m.to);
    out.swing = materialDiff(c, mover) - base;
    if (i >= 5) {
      const next = pv[i + 1];
      if (!next || !c.get(next.slice(2, 4) as Square)) break;
    }
  }
  return out;
}

/** Net material change for `mover` when playing `pv` from `fen` (`lineMaterial`). */
export const materialSwing = (fen: string, pv: string[], mover: 'w' | 'b') => lineMaterial(fen, pv, mover).swing;

const points = (xs: PieceSymbol[]) => xs.reduce((n, p) => n + VALUE[p], 0);
const COUNT = ['', '', 'two', 'three', 'four', 'five'];

/** ['r', 'p', 'p'] -> "a rook and two pawns" */
function pieceList(xs: PieceSymbol[]): string {
  const parts = (['q', 'r', 'b', 'n', 'p'] as const).flatMap((p) => {
    const n = xs.filter((x) => x === p).length;
    if (!n) return [];
    return [n > 1 ? `${COUNT[n] ?? n} ${NAME[p]}s` : p === 'q' ? 'the queen' : `a ${NAME[p]}`];
  });
  return joinAnd(parts);
}

/**
 * What one side is down after an exchange, in words: equal pieces traded off, a rook for a minor piece is "the
 * exchange", anything else is named ("a knight for two pawns"). Null when it is not at least 2 points down.
 */
export function describeLoss(lost: PieceSymbol[], won: PieceSymbol[]): string | null {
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
  if (points(down) - points(up) < 2) return null;
  const rest = down.filter((p) => p !== 'r');
  if (down.length - rest.length === 1 && up.length === 1 && minor(up[0]) && rest.every((p) => p === 'p')) {
    return rest.length ? `the exchange and ${pieceList(rest)}` : 'the exchange';
  }
  return pieceList(down) + (up.length ? ` for ${pieceList(up)}` : '');
}

/** Opponent pieces attacked by the piece that just moved, when it is a real fork (2+ targets worth more, or king). */
export function forkTargets(fen: string, uci: string): string[] {
  try {
    const c = new Chess(fen);
    const mv = c.move(uciToMove(uci));
    const to = mv.to;
    const me = mv.color;
    const myVal = VALUE[mv.promotion ?? mv.piece];
    const targets: string[] = [];
    for (const row of c.board()) {
      for (const sq of row) {
        if (!sq || sq.color === me || sq.type === 'p') continue;
        if (!c.attackers(sq.square, me).includes(to)) continue;
        const defended = c.attackers(sq.square, sq.color === 'w' ? 'w' : 'b').length > 0;
        if (sq.type === 'k' || VALUE[sq.type] > myVal || !defended)
          targets.push(sq.type === 'k' ? 'king' : `${NAME[sq.type]} on ${sq.square}`);
      }
    }
    if (targets.length >= 2) return targets;
  } catch {
    /* illegal line */
  }
  return [];
}

/**
 * The mover's piece that the reply takes for nothing: the exchange on its square wins the opponent the whole piece.
 * A defended piece, or one that only gets traded, is not hanging. A pawn on another square is not worth a mention.
 */
function hangingPiece(m: MoveReview): { piece: PieceSymbol; square: string; moved: boolean } | null {
  const square = m.playedPv[1]?.slice(2, 4) as Square | undefined;
  if (!square) return null;
  try {
    const c = new Chess(m.fenAfter);
    const target = c.get(square);
    if (!target) return null;
    const moved = square === m.uci.slice(2, 4);
    if (!moved && target.type === 'p') return null;
    // a piece that just captured something is being traded for it
    if (moved && new Chess(m.fenBefore).get(square)) return null;
    return exchangeGain(c, square) >= VALUE[target.type] ? { piece: target.type, square, moved } : null;
  } catch {
    return null;
  }
}

/** How the sentences name the player who moved: "you", "your opponent", or the colour when neither player is the user. */
function voiceOf(color: 'w' | 'b', you: 'w' | 'b' | undefined) {
  if (color === you) return { who: 'you', Who: 'You', whose: 'your', plural: true };
  if (you) return { who: 'your opponent', Who: 'Your opponent', whose: "your opponent's", plural: false };
  const name = color === 'w' ? 'White' : 'Black';
  return { who: name, Who: name, whose: `${name}'s`, plural: false };
}

export interface ExplainContext {
  openingName?: string;
  /** the colour the user played; absent when neither player is the user */
  you?: 'w' | 'b';
}

/** From this win chance on, the mover is better: a Great move then keeps an advantage, else it is just the only good one. */
const ADVANTAGE = 60;

/** Rule-based "coach" sentences for one move, in the user's point of view. First sentence is the headline. */
export function explainMove(m: MoveReview, ctx: ExplainContext = {}): string[] {
  const out: string[] = [];
  const me = m.color;
  const v = voiceOf(me, ctx.you);
  const mateAfter = moverMate(m.scoreAfter, me);
  const mateBest = moverMate(m.bestScore, me);
  const isCheckmate = m.san.endsWith('#');

  if (isCheckmate) return ['Checkmate. Game over.'];

  switch (m.cls) {
    case 'forced':
      return ['The only legal move.'];
    case 'book':
      return [ctx.openingName ? `A known opening move (${ctx.openingName}).` : 'A known opening move.'];
    default:
  }

  const good =
    m.cls === 'brilliant' ||
    m.cls === 'great' ||
    m.cls === 'best' ||
    m.cls === 'excellent' ||
    m.cls === 'good' ||
    m.cls === 'none';
  const played = lineMaterial(m.fenBefore, m.playedPv, me);
  const best = lineMaterial(m.fenBefore, m.bestPv, me);

  if (good) {
    if (m.cls === 'brilliant')
      out.push(
        `A brilliant sacrifice: ${v.who} ${v.plural ? 'give' : 'gives'} up material, but the position more than holds.`,
      );
    else if (m.cls === 'great')
      out.push(
        `A great find: the only ${m.winBefore >= ADVANTAGE ? `move that keeps ${v.whose} advantage` : 'good move here'}. Everything else is clearly worse.`,
      );
    else if (m.cls === 'best') out.push("The engine's top choice.");
    else if (m.cls === 'excellent') out.push('An excellent move, practically as good as the best one.');
    else if (m.cls === 'none') {
      // lichess's verdict-free moves: anything that keeps the win chances within 5 points
      out.push(
        m.bestUci === m.uci
          ? "The engine's top choice."
          : `Fine${m.bestSan ? `, though ${m.bestSan} was a little better` : ''}.`,
      );
    } else out.push(`A solid move${m.bestSan ? `, though ${m.bestSan} was a little stronger` : ''}.`);

    if (mateAfter !== undefined && mateAfter > 0) out.push(`It leads to a forced checkmate in ${mateAfter}.`);
    const fork = forkTargets(m.fenBefore, m.uci);
    if (fork.length >= 2) out.push(`It forks the ${joinAnd(fork)}.`);
    if (played.swing >= 2 && m.cls !== 'brilliant') {
      const gain = describeLoss(played.won, played.lost);
      if (gain) out.push(`It wins ${gain}.`);
    }
    if (m.san.includes('=')) out.push('Promotes the pawn.');
    else if (m.san.includes('+') && out.length < 2) out.push('Gives check.');
    return out;
  }

  // inaccuracy / mistake / miss / blunder
  if (mateAfter !== undefined && mateAfter < 0) {
    out.push(`This allows checkmate in ${-mateAfter}.`);
  } else if (mateBest !== undefined && mateBest > 0 && !(mateAfter !== undefined && mateAfter > 0)) {
    out.push(`${v.Who} missed a forced checkmate in ${mateBest}${m.bestSan ? `, starting with ${m.bestSan}` : ''}.`);
  } else if (mateBest !== undefined && mateBest > 0 && mateAfter !== undefined && mateAfter > mateBest) {
    out.push(
      `Still mating, but slower: ${m.bestSan ?? 'the best move'} mates in ${mateBest}, this takes ${mateAfter}.`,
    );
  }

  if (played.swing <= -2 && played.swing < best.swing - 1) {
    const hit = hangingPiece(m);
    const loss = describeLoss(played.lost, played.won);
    // when the line loses clearly more than that piece, the whole loss is the news
    if (hit && VALUE[hit.piece] + 2 > -played.swing) {
      out.push(
        hit.moved
          ? `This hangs ${v.whose} ${NAME[hit.piece]}: it can be taken on ${hit.square}.`
          : `This leaves ${v.whose} ${NAME[hit.piece]} on ${hit.square} en prise.`,
      );
    } else if (loss) out.push(`This loses ${loss}.`);
    else out.push('This lets a pawn promote.');
  }

  if (best.swing >= 2 && best.swing - played.swing >= 2 && m.bestSan) {
    const fork = forkTargets(m.fenBefore, m.bestPv[0]);
    const gain = describeLoss(best.won, best.lost);
    if (fork.length >= 2) out.push(`${v.Who} missed a fork: ${m.bestSan} attacks the ${joinAnd(fork)}.`);
    else out.push(`${v.Who} missed the chance to ${gain ? `win ${gain}` : 'promote a pawn'} with ${m.bestSan}.`);
  } else if (m.bestSan?.includes('=') && !m.san.includes('=')) {
    out.push(`Promoting with ${m.bestSan} was stronger.`);
  }

  if (out.length === 0 || m.cls === 'miss') {
    const before = Math.round(m.winBefore);
    const after = Math.round(m.winAfter);
    if (m.cls === 'miss') {
      out.push(`${v.Who} let a good chance go: ${before}% win chance down to ${after}%.`);
    } else out.push(`This drops ${v.whose} winning chances from ${before}% to ${after}%.`);
  }
  return out;
}

function joinAnd(xs: string[]): string {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
