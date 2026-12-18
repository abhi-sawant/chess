import { Chess, type Square } from 'chess.js';
import { materialDiff, uciToMove } from './buildReview';
import type { MoveReview, Score } from './types';

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** Mate distance for the mover: positive = mover mates in N, negative = mover gets mated in N. */
export function moverMate(s: Score | undefined, color: 'w' | 'b'): number | undefined {
  if (s?.mate === undefined || s.mate === 0) return undefined;
  return color === 'w' ? s.mate : -s.mate;
}

/**
 * Net material change for `mover` when playing `pv` from `fen`: walks up to 6 plies and
 * keeps going while captures continue (max 10), so a trade is not counted halfway.
 */
export function materialSwing(fen: string, pv: string[], mover: 'w' | 'b'): number {
  let c: Chess;
  try {
    c = new Chess(fen);
  } catch {
    return 0;
  }
  const base = materialDiff(c, mover);
  let last = base;
  for (let i = 0; i < Math.min(pv.length, 10); i++) {
    try {
      c.move(uciToMove(pv[i]));
    } catch {
      break;
    }
    last = materialDiff(c, mover);
    if (i >= 5) {
      const next = pv[i + 1];
      if (!next) break;
      const target = c.get(next.slice(2, 4) as Square);
      if (!target) break;
    }
  }
  return last - base;
}

export function materialWord(points: number): string {
  const p = Math.round(Math.abs(points));
  if (p >= 9) return 'the queen';
  if (p >= 5) return 'a rook';
  if (p >= 3) return 'a piece';
  if (p === 2) return 'the exchange';
  if (p === 1) return 'a pawn';
  return 'material';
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

/** The mover's piece that the reply captures right away, if the reply is a capture. */
function capturedByReply(fenAfter: string, reply: string | undefined): { name: string; square: string } | null {
  if (!reply) return null;
  try {
    const c = new Chess(fenAfter);
    const sq = reply.slice(2, 4) as Square;
    const target = c.get(sq);
    if (!target) return null;
    return { name: NAME[target.type], square: sq };
  } catch {
    return null;
  }
}

export interface ExplainContext {
  openingName?: string;
}

/** Rule-based "coach" sentences for one move. First sentence is the headline. */
export function explainMove(m: MoveReview, ctx: ExplainContext = {}): string[] {
  const out: string[] = [];
  const me = m.color;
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
  const playedSwing = materialSwing(m.fenBefore, m.playedPv, me);
  const bestSwing = m.bestPv.length ? materialSwing(m.fenBefore, m.bestPv, me) : 0;

  if (good) {
    if (m.cls === 'brilliant')
      out.push('A brilliant sacrifice: you give up material, but the position more than holds.');
    else if (m.cls === 'great')
      out.push('A great find: the only move that keeps your advantage. Everything else is clearly worse.');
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
    if (playedSwing >= 2 && m.cls !== 'brilliant') out.push(`It wins ${materialWord(playedSwing)}.`);
    if (m.san.includes('=')) out.push('Promotes the pawn.');
    else if (m.san.includes('+') && out.length < 2) out.push('Gives check.');
    return out;
  }

  // inaccuracy / mistake / miss / blunder
  if (mateAfter !== undefined && mateAfter < 0) {
    out.push(`This allows checkmate in ${-mateAfter}.`);
  } else if (mateBest !== undefined && mateBest > 0 && !(mateAfter !== undefined && mateAfter > 0)) {
    out.push(`You missed a forced checkmate in ${mateBest}${m.bestSan ? `, starting with ${m.bestSan}` : ''}.`);
  } else if (mateBest !== undefined && mateBest > 0 && mateAfter !== undefined && mateAfter > mateBest) {
    out.push(
      `Still mating, but slower: ${m.bestSan ?? 'the best move'} mates in ${mateBest}, this takes ${mateAfter}.`,
    );
  }

  const reply = m.playedPv[1];
  if (playedSwing <= -2 && playedSwing < bestSwing - 1) {
    const hit = capturedByReply(m.fenAfter, reply);
    if (hit && hit.square === m.uci.slice(2, 4))
      out.push(`This hangs your ${hit.name}: it can be taken on ${hit.square}.`);
    else if (hit && hit.name !== 'pawn') out.push(`This leaves your ${hit.name} on ${hit.square} en prise.`);
    else out.push(`This loses ${materialWord(playedSwing)}.`);
  }

  if (bestSwing >= 2 && bestSwing - playedSwing >= 2 && m.bestSan) {
    const fork = forkTargets(m.fenBefore, m.bestPv[0]);
    if (fork.length >= 2) out.push(`You missed a fork: ${m.bestSan} attacks the ${joinAnd(fork)}.`);
    else out.push(`You missed the chance to win ${materialWord(bestSwing)} with ${m.bestSan}.`);
  } else if (m.bestSan?.includes('=') && !m.san.includes('=')) {
    out.push(`Promoting with ${m.bestSan} was stronger.`);
  }

  if (out.length === 0 || m.cls === 'miss') {
    const before = Math.round(m.winBefore);
    const after = Math.round(m.winAfter);
    if (m.cls === 'miss') {
      out.push(
        `Your opponent had just gone wrong, and this move let the chance go: ${before}% win chance down to ${after}%.`,
      );
    } else out.push(`This drops your winning chances from ${before}% to ${after}%.`);
  }
  return out;
}

function joinAnd(xs: string[]): string {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
