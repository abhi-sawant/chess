import type { GameFact } from '../db/gameFacts';
import type { ReviewFact, SideFacts } from '../review/reviewFacts';
import type { ReviewMethod } from '../review/types';
import { MIN_GAMES, points } from './insights';

/**
 * Play-quality stats for the Insights page: your reviewed games, read through the review facts
 * (review/reviewFacts.ts) with one review method. Pure functions; only games with a review fact count.
 */

export interface MyReview {
  game: GameFact;
  me: SideFacts;
  opp: SideFacts;
  color: 'w' | 'b';
  fact: ReviewFact;
}

/** Your side of each reviewed game, by `method`, in the games' order. */
export function joinReviews(games: GameFact[], facts: Map<string, ReviewFact>, method: ReviewMethod): MyReview[] {
  const out: MyReview[] = [];
  for (const game of games) {
    if (!game.reviewed || !game.myColor) continue;
    const fact = facts.get(game.id);
    const m = fact?.m?.[method];
    if (!fact || !m) continue;
    const color = game.myColor === 'white' ? 'w' : 'b';
    out.push({ game, color, me: m[color], opp: m[color === 'w' ? 'b' : 'w'], fact });
  }
  return out;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
const round1 = (n: number) => Math.round(n * 10) / 10;
const r1 = (n: number | undefined) => (n === undefined ? undefined : round1(n));
function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface QualitySummary {
  games: number;
  acc?: number;
  oppAcc?: number;
  acpl?: number;
  /** per game */
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  misses: number;
  /** games without a mistake, miss or blunder of yours, in percent */
  clean: number;
  /** median move number (not ply) of your first mistake, miss or blunder, in games that had one */
  firstErrorMove?: number;
}
export function qualitySummary(rs: MyReview[]): QualitySummary {
  const n = rs.length;
  const per = (f: (s: SideFacts) => number) => (n ? round1(rs.reduce((a, r) => a + f(r.me), 0) / n) : 0);
  const firsts = rs.flatMap((r) => (r.me.firstError ? [Math.ceil(r.me.firstError / 2)] : []));
  return {
    games: n,
    acc: r1(avg(rs.map((r) => r.me.acc))),
    oppAcc: r1(avg(rs.map((r) => r.opp.acc))),
    acpl: r1(avg(rs.map((r) => r.me.acpl))),
    blunders: per((s) => s.blunders),
    mistakes: per((s) => s.mistakes),
    inaccuracies: per((s) => s.inacc),
    misses: per((s) => s.misses),
    clean: n ? round1(((n - firsts.length) / n) * 100) : 0,
    firstErrorMove: median(firsts),
  };
}

export interface AccuracyPoint {
  /** YYYY-MM-01, so it plots on a date axis */
  date: string;
  games: number;
  acc: number;
  oppAcc: number;
}
/** Average accuracy per month (yours and your opponents'), months with at least `min` reviewed games. */
export function accuracyByMonth(rs: MyReview[], min = 3): AccuracyPoint[] {
  const m = new Map<string, MyReview[]>();
  for (const r of rs) {
    const k = r.game.playedAt.slice(0, 7);
    const arr = m.get(k);
    if (arr) arr.push(r);
    else m.set(k, [r]);
  }
  return [...m]
    .filter(([, arr]) => arr.length >= min)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, arr]) => ({
      date: `${k}-01`,
      games: arr.length,
      acc: round1(avg(arr.map((r) => r.me.acc))!),
      oppAcc: round1(avg(arr.map((r) => r.opp.acc))!),
    }));
}

export const PHASE_LABEL = ['Opening', 'Middlegame', 'Endgame'] as const;
export interface PhaseRow {
  phase: (typeof PHASE_LABEL)[number];
  /** games in which you made a move in this phase */
  games: number;
  acc?: number;
  oppAcc?: number;
  /** your mistakes, misses and blunders per 10 of your moves in this phase */
  errPer10?: number;
  oppErrPer10?: number;
}
export function phaseStats(rs: MyReview[]): PhaseRow[] {
  return PHASE_LABEL.map((phase, i) => {
    const mine = rs.filter((r) => r.me.movesByPhase[i] > 0);
    const moves = mine.reduce((a, r) => a + r.me.movesByPhase[i], 0);
    const errs = mine.reduce((a, r) => a + r.me.errByPhase[i], 0);
    const oMoves = rs.reduce((a, r) => a + r.opp.movesByPhase[i], 0);
    const oErrs = rs.reduce((a, r) => a + r.opp.errByPhase[i], 0);
    return {
      phase,
      games: mine.length,
      acc: r1(avg(mine.flatMap((r) => (r.me.phaseAcc[i] === null ? [] : [r.me.phaseAcc[i]])))),
      oppAcc: r1(avg(rs.flatMap((r) => (r.opp.phaseAcc[i] === null ? [] : [r.opp.phaseAcc[i]])))),
      errPer10: moves ? round1((errs / moves) * 10) : undefined,
      oppErrPer10: oMoves ? round1((oErrs / oMoves) * 10) : undefined,
    };
  });
}

/** The phase with the most errors per move, when every phase compared has at least MIN_GAMES games. */
export function weakestPhase(rows: PhaseRow[]): PhaseRow | undefined {
  const ok = rows.filter((r) => r.games >= MIN_GAMES && r.errPer10 !== undefined);
  if (ok.length < 2) return undefined;
  return ok.reduce((a, b) => (b.errPer10! > a.errPer10! ? b : a));
}

export interface Conversion {
  /** reviewed games in which you stood winning at some point */
  winning: number;
  /** of those, won */
  converted: number;
  convertedPct?: number;
  /** reviewed games in which your opponent stood winning */
  losing: number;
  /** of those, not lost */
  saved: number;
  savedPct?: number;
  /** of the games you stood winning in, drawn and lost */
  drawnFromWinning: number;
  lostFromWinning: number;
}
const winningPly = (r: MyReview, side: 'me' | 'opp') => {
  const c = side === 'me' ? r.color : r.color === 'w' ? 'b' : 'w';
  return c === 'w' ? r.fact.wWinning : r.fact.bWinning;
};
/** How often a winning position became a win, and a losing one was saved (`WINNING` win% or more, about +4). */
export function conversion(rs: MyReview[]): Conversion {
  const win = rs.filter((r) => winningPly(r, 'me') !== undefined);
  const lose = rs.filter((r) => winningPly(r, 'opp') !== undefined);
  const converted = win.filter((r) => r.game.myResult === 'win').length;
  const saved = lose.filter((r) => r.game.myResult !== 'loss').length;
  return {
    winning: win.length,
    converted,
    convertedPct: win.length ? round1((converted / win.length) * 100) : undefined,
    losing: lose.length,
    saved,
    savedPct: lose.length ? round1((saved / lose.length) * 100) : undefined,
    drawnFromWinning: win.filter((r) => r.game.myResult === 'draw').length,
    lostFromWinning: win.filter((r) => r.game.myResult === 'loss').length,
  };
}

export interface Thrown {
  game: GameFact;
  /** ply where you first stood winning */
  winningPly: number;
  /** your move that gave the most away after that, if any */
  throwPly?: number;
  loss?: number;
}
/** Win% a move must give away to be named as the one that threw the game. */
const THROW_MIN = 10;

/** Games you stood winning in (about +4) but did not win, newest first. */
export function thrownGames(rs: MyReview[], n = 8): Thrown[] {
  return rs
    .filter((r) => winningPly(r, 'me') !== undefined && r.game.myResult !== 'win')
    .sort((a, b) => (a.game.playedAt < b.game.playedAt ? 1 : -1))
    .slice(0, n)
    .map((r) => {
      const t = r.color === 'w' ? r.fact.wThrow : r.fact.bThrow;
      // a small slip is not what threw the game (a lost-on-time or a drawn-by-repetition one has no single culprit)
      const big = t && t.loss >= THROW_MIN ? t : undefined;
      return { game: r.game, winningPly: winningPly(r, 'me')!, throwPly: big?.ply, loss: big?.loss };
    });
}

export interface OpeningOutcome {
  family: string;
  color: 'white' | 'black';
  games: number;
  /** your average win% after move 10 and 15 (games that got that far), lichess's scale: 50 is level */
  win20?: number;
  win30?: number;
  /** your score in these games, percent */
  pct: number;
}
/** Where each opening leaves you, from the engine's eval after move 10 and 15, per family and colour. */
export function openingOutcomes(rs: MyReview[], min = 5): OpeningOutcome[] {
  const m = new Map<string, MyReview[]>();
  for (const r of rs) {
    if (!r.game.opening.family) continue;
    const k = `${r.game.myColor}|${r.game.opening.family}`;
    const arr = m.get(k);
    if (arr) arr.push(r);
    else m.set(k, [r]);
  }
  const mine = (r: MyReview, w: number | undefined) => (w === undefined ? [] : [r.color === 'w' ? w : 100 - w]);
  return [...m.values()]
    .filter((arr) => arr.length >= min)
    .map((arr) => ({
      family: arr[0].game.opening.family,
      color: arr[0].game.myColor!,
      games: arr.length,
      win20: r1(avg(arr.flatMap((r) => mine(r, r.fact.win20)))),
      win30: r1(avg(arr.flatMap((r) => mine(r, r.fact.win30)))),
      pct: round1((arr.reduce((a, r) => a + points(r.game), 0) / arr.length) * 100),
    }))
    .sort((a, b) => b.games - a.games);
}

/** Your average accuracy in wins, draws and losses. */
export function accuracyByResult(rs: MyReview[]): { result: 'win' | 'draw' | 'loss'; games: number; acc?: number }[] {
  return (['win', 'draw', 'loss'] as const).map((result) => {
    const arr = rs.filter((r) => r.game.myResult === result);
    return { result, games: arr.length, acc: r1(avg(arr.map((r) => r.me.acc))) };
  });
}
