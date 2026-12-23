import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { materialDiff, uciToMove } from './buildReview';
import { exchangeGain } from './methods/offer';
import {
  backRankMate,
  lineThreat,
  motifOf,
  outcome,
  playLine,
  traded,
  VALUE,
  type Motif,
  type MotifKind,
  type Outcome,
  type Played,
  type Target,
  type Threat,
} from './motifs';
import { ERROR_CLS, type MoveReview, type Score } from './types';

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
  const { down, up } = traded(lost, won);
  if (points(down) - points(up) < 2) return null;
  const rest = down.filter((p) => p !== 'r');
  const minor = up[0] === 'n' || up[0] === 'b';
  if (down.length - rest.length === 1 && up.length === 1 && minor && rest.every((p) => p === 'p')) {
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

type Voice = ReturnType<typeof voiceOf>;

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

/**
 * Why a move was good or bad, for counting: the tactic where the line shows one (`MotifKind`), else what it cost.
 * - `mate`, `back-rank`: a forced checkmate; `slower-mate`: still winning, but later
 * - `hanging`: a piece that can simply be taken; `material`: material lost or won some other way; `pawn`: just a pawn
 * - `threat`: the move lets a strong threat in (or was one)
 * - `win-chance`: nothing concrete, only the change of the win chance; `praise`: a word about a good move
 */
export type ReasonKind =
  | MotifKind
  | 'mate'
  | 'back-rank'
  | 'slower-mate'
  | 'hanging'
  | 'material'
  | 'pawn'
  | 'promotion'
  | 'threat'
  | 'check'
  | 'win-chance'
  | 'praise';

export interface Reason {
  kind: ReasonKind;
  /** allowed: what the move lets the opponent do; missed: what a better move would have done; done: what it does itself */
  role: 'allowed' | 'missed' | 'done';
  text: string;
}

/** From this win chance on, the mover is better: a Great move then keeps an advantage, else it is just the only good one. */
const ADVANTAGE = 60;

/** The reasons' sentences (`explainReasons`). */
export const explainMove = (m: MoveReview, ctx: ExplainContext = {}): string[] =>
  explainReasons(m, ctx).map((r) => r.text);

/** Rule-based "coach" reasons for one move, in the user's point of view. The first is the headline. */
export function explainReasons(m: MoveReview, ctx: ExplainContext = {}): Reason[] {
  const out: Reason[] = [];
  const me = m.color;
  const v = voiceOf(me, ctx.you);
  const mateAfter = moverMate(m.scoreAfter, me);
  const mateBest = moverMate(m.bestScore, me);

  if (m.san.endsWith('#')) return [{ kind: 'mate', role: 'done', text: 'Checkmate. Game over.' }];

  const praise = (text: string) => out.push({ kind: 'praise', role: 'done', text });
  const done = (kind: ReasonKind, text: string) => out.push({ kind, role: 'done', text });
  const allowed = (kind: ReasonKind, text: string) => out.push({ kind, role: 'allowed', text });
  const missed = (kind: ReasonKind, text: string) => out.push({ kind, role: 'missed', text });

  switch (m.cls) {
    case 'forced':
      praise('The only legal move.');
      return out;
    case 'book':
      praise(ctx.openingName ? `A known opening move (${ctx.openingName}).` : 'A known opening move.');
      return out;
    default:
  }

  const played = lineMaterial(m.fenBefore, m.playedPv, me);

  if (!ERROR_CLS.has(m.cls)) {
    if (m.cls === 'brilliant')
      praise(
        `A brilliant sacrifice: ${v.who} ${v.plural ? 'give' : 'gives'} up material, but the position more than holds.`,
      );
    else if (m.cls === 'great')
      praise(
        `A great find: the only ${m.winBefore >= ADVANTAGE ? `move that keeps ${v.whose} advantage` : 'good move here'}. Everything else is clearly worse.`,
      );
    else if (m.cls === 'best') praise("The engine's top choice.");
    else if (m.cls === 'excellent') praise('An excellent move, practically as good as the best one.');
    else if (m.cls === 'none') {
      // lichess's verdict-free moves: anything that keeps the win chances within 5 points
      praise(
        m.bestUci === m.uci
          ? "The engine's top choice."
          : `Fine${m.bestSan ? `, though ${m.bestSan} was a little better` : ''}.`,
      );
    } else praise(`A solid move${m.bestSan ? `, though ${m.bestSan} was a little stronger` : ''}.`);

    if (mateAfter !== undefined && mateAfter > 0) done('mate', `It leads to a forced checkmate in ${mateAfter}.`);
    const fork = forkTargets(m.fenBefore, m.uci);
    if (fork.length >= 2) done('fork', `It forks the ${joinAnd(fork)}.`);
    if (played.swing >= 2 && m.cls !== 'brilliant') {
      const gain = describeLoss(played.won, played.lost);
      if (gain) done('material', `It wins ${gain}.`);
    }
    if (m.san.includes('=')) done('promotion', 'Promotes the pawn.');
    else if (m.san.includes('+') && out.length < 2) done('check', 'Gives check.');
    return out;
  }

  // inaccuracy / mistake / miss / blunder
  const best = lineMaterial(m.fenBefore, m.bestPv, me);
  const line = playLine(m.fenBefore, m.playedPv);
  const better = playLine(m.fenBefore, m.bestPv);
  if (mateAfter !== undefined && mateAfter < 0) {
    const back = backRankMate(line);
    allowed(back ? 'back-rank' : 'mate', `This allows checkmate in ${-mateAfter}${back ? ' on the back rank' : ''}.`);
  } else if (mateBest !== undefined && mateBest > 0 && !(mateAfter !== undefined && mateAfter > 0)) {
    const back = backRankMate(better);
    missed(
      back ? 'back-rank' : 'mate',
      `${v.Who} missed a forced checkmate in ${mateBest}${back ? ' on the back rank' : ''}${m.bestSan ? `, starting with ${m.bestSan}` : ''}.`,
    );
  } else if (mateBest !== undefined && mateBest > 0 && mateAfter !== undefined && mateAfter > mateBest) {
    missed(
      'slower-mate',
      `Still mating, but slower: ${m.bestSan ?? 'the best move'} mates in ${mateBest}, this takes ${mateAfter}.`,
    );
  }

  const after = outcome(line);
  const instead = outcome(better);
  const start = materialDiff(new Chess(m.fenBefore), me);
  // taking back what was just lost, or part of it, is no gain
  const win = (net: number) => (start < 0 && start + net <= 0 ? 'win back' : 'win');
  // a piece that the rest of the stored line wins back was not lost
  const kept = (end: Outcome | null, sign: 1 | -1) => !end || end.net * sign >= 2;
  if (played.swing <= -2 && played.swing < best.swing - 1) {
    const hit = hangingPiece(m);
    const loss = describeLoss(played.lost, played.won);
    // when the line loses clearly more than that piece, the whole loss is the news
    if (hit && VALUE[hit.piece] + 2 > -played.swing) {
      allowed(
        'hanging',
        hit.moved
          ? `This hangs ${v.whose} ${NAME[hit.piece]}: it can be taken on ${hit.square}.`
          : `This leaves ${v.whose} ${NAME[hit.piece]} on ${hit.square} en prise.`,
      );
    } else if (loss && kept(after, -1)) {
      const how = winningMotif(line, after);
      allowed(how?.kind ?? 'material', `This loses ${loss}${how ? motifText(false, how) : ''}.`);
    } else if (!loss) allowed('promotion', 'This lets a pawn promote.');
  }

  if (best.swing >= 2 && best.swing - played.swing >= 2 && kept(instead, 1) && m.bestSan) {
    const how = winningMotif(better, instead);
    const gain = describeLoss(best.won, best.lost);
    missed(
      how?.kind ?? (gain ? 'material' : 'promotion'),
      `${v.Who} missed the chance to ${gain ? `${win(best.swing)} ${gain}` : 'promote a pawn'} with ${m.bestSan}${how ? motifText(true, how) : ''}.`,
    );
  } else if (m.bestSan?.includes('=') && !m.san.includes('=')) {
    missed('promotion', `Promoting with ${m.bestSan} was stronger.`);
  }

  if (!out.length) out.push(...smallReasons(m, v, line, after, instead, win(1), ctx.you));

  if (out.length === 0 || m.cls === 'miss') {
    const before = Math.round(m.winBefore);
    const now = Math.round(m.winAfter);
    out.push({
      kind: 'win-chance',
      role: 'done',
      text:
        m.cls === 'miss'
          ? `${v.Who} let a good chance go: ${before}% win chance down to ${now}%.`
          : `This drops ${v.whose} winning chances from ${before}% to ${now}%.`,
    });
  }
  return out;
}

/** The tactic behind the material a line wins or loses. */
const winningMotif = (line: Played, end: Outcome | null): Motif | null =>
  end && Math.abs(end.net) >= 2 ? motifOf(line, end) : null;

const onSquare = (t: Target) => (t.piece === 'k' ? 'king' : `${NAME[t.piece]} on ${t.square}`);

/** The end of a sentence about lost or missed material: ": Nc7+ forks the king and the rook on a8" */
function motifText(missed: boolean, { kind, san, at, targets: [hit, ...rest] }: Motif): string {
  // the missed move itself does it: "… with exf6, which uncovers …"
  const lead = missed && at === 0 ? ', which' : `: ${at < 2 ? san : `later ${san}`}`;
  switch (kind) {
    case 'fork':
      return `${lead} forks the ${joinAnd([...rest, hit].sort((a, b) => VALUE[b.piece] - VALUE[a.piece]).map((t, i) => (i ? 'the ' : '') + onSquare(t)))}`;
    case 'discovered':
      return `${lead} uncovers an attack on the ${onSquare(hit)}`;
    case 'pin':
      return `: ${at < 0 ? '' : `after ${san} `}the ${onSquare(hit)} is pinned to the king`;
    case 'trapped':
      return `: after ${san} the ${onSquare(hit)} is trapped`;
  }
}

/** Half-moves into a line within which a pawn has to fall: further on, the engine's line is a guess. */
const SOON = 6;

/** The reasons looked for when no piece is lost or won: a pawn, then a threat. */
function smallReasons(
  m: MoveReview,
  v: Voice,
  line: Played,
  after: Outcome | null,
  instead: Outcome | null,
  win: string,
  you: 'w' | 'b' | undefined,
): Reason[] {
  // both lines have to be clear about the material: a pawn that the best line loses too is no reason
  if (after && instead && after.net < instead.net) {
    if (after.net < 0 && after.at <= SOON && justAPawn(after.lost, after.won))
      return [{ kind: 'pawn', role: 'allowed', text: lostPawn() }];
    if (instead.net > 0 && instead.at <= SOON && justAPawn(instead.won, instead.lost) && m.bestSan)
      return [{ kind: 'pawn', role: 'missed', text: `${v.Who} missed the chance to ${win} a pawn with ${m.bestSan}.` }];
  }
  const them = voiceOf(m.color === 'w' ? 'b' : 'w', you);
  const allowed = lineThreat(m.fenAfter, m.playedPv.slice(1), bestThen(m, m.playedPv[1]));
  if (allowed)
    return [
      {
        kind: 'threat',
        role: 'allowed',
        text: `${them.Who} can reply ${allowed.san}, threatening ${aim(allowed, v)}.`,
      },
    ];
  const made = lineThreat(m.fenBefore, m.bestPv, { fen: m.fenBefore, uci: m.uci });
  if (made)
    return [{ kind: 'threat', role: 'missed', text: `${made.san} was stronger: it threatens ${aim(made, them)}.` }];
  return [];

  function lostPawn(): string {
    const { at } = after!;
    const { to } = line.steps[at].m;
    const first = line.steps[1].m.san;
    // the pawn as the user sees it on the board after the move, unless something moved to or from its square meanwhile
    const still = line.steps.slice(1, at).every(({ m: x }) => x.from !== to && x.to !== to);
    if (!still || new Chess(m.fenAfter).get(to)?.type !== 'p') return `This loses a pawn after ${first}.`;
    return `This loses ${v.whose} pawn on ${to} ${at === 1 ? 'to' : 'after'} ${first}.`;
  }
}

/** The opponent's reply played after the best move instead: a threat it makes there too is not the mistake's doing. */
function bestThen(m: MoveReview, uci: string): { fen: string; uci: string } | undefined {
  if (!m.bestUci) return undefined;
  const c = new Chess(m.fenBefore);
  c.move(uciToMove(m.bestUci));
  return { fen: c.fen(), uci };
}

const aim = (t: Threat, owner: Voice) =>
  t.target ? `${owner.whose} ${NAME[t.target.piece]} on ${t.target.square}` : 'checkmate';

/** One side is up exactly one pawn, everything else traded off. */
function justAPawn(won: PieceSymbol[], lost: PieceSymbol[]): boolean {
  const { down, up } = traded(won, lost);
  return down.length - up.length === 1 && [...down, ...up].every((p) => p === 'p');
}

function joinAnd(xs: string[]): string {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}
