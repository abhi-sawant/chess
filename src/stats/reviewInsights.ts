import type { GameFact } from '../db/gameFacts';
import type { ReviewFact, SideFacts } from '../review/reviewFacts';
import type { ReviewMethod } from '../review/types';
import { hasMonth, localMonth } from './dates';
import { MIN_GAMES, points } from './insights';

type Result = 'win' | 'draw' | 'loss';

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

/* ---------------- which games were reviewed ---------------- */

export interface ReviewBias {
  /** the result there is too much of among the reviewed games */
  result: Result;
  /** its share of the reviewed games and of all the games, percent */
  reviewedPct: number;
  allPct: number;
}
const RESULTS: Result[] = ['win', 'draw', 'loss'];
const countResults = (games: GameFact[]) => {
  const n: Record<Result, number> = { win: 0, draw: 0, loss: 0 };
  for (const g of games) if (g.myResult) n[g.myResult]++;
  return n;
};
/** Points a result's share may be off before the reviewed games stop standing for all of them. */
const BIAS_MIN = 10;

/**
 * Whether the reviewed games have a different win/loss mix from all the games in view. Reviewing only losses (what the
 * To review queue offers) makes every winning position a lost one, so accuracy, conversion and saved positions say
 * nothing about your play in general. Undefined when the mix is close, or the gap could be luck in a small sample.
 */
export function reviewBias(games: GameFact[], rs: MyReview[]): ReviewBias | undefined {
  if (!rs.length || !games.length) return undefined;
  const all = countResults(games);
  const got = countResults(rs.map((r) => r.game));
  const rows = RESULTS.map((result) => {
    const p = all[result] / games.length;
    const q = got[result] / rs.length;
    return { result, p, q, z: Math.abs(q - p) / Math.sqrt(Math.max(p * (1 - p), 0.01) / rs.length) };
  });
  if (!rows.some((r) => Math.abs(r.q - r.p) * 100 >= BIAS_MIN && r.z >= 1.96)) return undefined;
  const over = rows.reduce((a, b) => (b.q - b.p > a.q - a.p ? b : a));
  return { result: over.result, reviewedPct: Math.round(over.q * 100), allPct: Math.round(over.p * 100) };
}

/**
 * The unreviewed games to review, newest first, so that the reviewed ones get the win/draw/loss mix of all of them: the
 * fewest that do it, or `max` in the same proportion.
 */
export function balancedSample(games: GameFact[], max = 200): string[] {
  const all = countResults(games);
  const got = countResults(games.filter((g) => g.reviewed));
  const total = Math.max(0, ...RESULTS.map((r) => (all[r] ? got[r] / (all[r] / games.length) : 0)));
  const need = RESULTS.map((r) => Math.max(0, Math.round((total * all[r]) / games.length) - got[r]));
  const sum = need.reduce((a, b) => a + b, 0);
  const scale = sum > max ? max / sum : 1;
  const open = games
    .filter((g) => !g.reviewed)
    .sort((a, b) => (a.playedAt < b.playedAt ? 1 : a.playedAt > b.playedAt ? -1 : 0));
  return RESULTS.flatMap((r, i) => open.filter((g) => g.myResult === r).slice(0, Math.floor(need[i] * scale))).map(
    (g) => g.id,
  );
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

const rounded = (n: number | undefined) => (n === undefined ? undefined : Math.round(n));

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
    firstErrorMove: rounded(median(firsts)),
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
    if (!hasMonth(r.game)) continue;
    const k = localMonth(r.game.playedAt);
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
  /** your accuracy minus your opponent's, averaged over the games where both have one, and how sure it is (z-score) */
  gap?: number;
  gapZ?: number;
}
/** Mean of the differences and its z-score. */
function paired(xs: number[]): { gap?: number; gapZ?: number } {
  const m = avg(xs);
  if (m === undefined) return {};
  const v = xs.length > 1 ? xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) : 0;
  return { gap: round1(m), gapZ: v ? m / Math.sqrt(v / xs.length) : 0 };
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
      ...paired(
        rs.flatMap((r) => {
          const [a, b] = [r.me.phaseAcc[i], r.opp.phaseAcc[i]];
          return a === null || b === null ? [] : [a - b];
        }),
      ),
    };
  });
}

const errGap = (r: PhaseRow) => (r.errPer10 ?? 0) - (r.oppErrPer10 ?? 0);
/**
 * The phase where you lose most ground to your opponents: by accuracy, then by errors when that is equal. Some phases
 * are harder for everyone, so your own error rates alone would always name the middlegame. Undefined when you are
 * behind in none, or fewer than two phases have MIN_GAMES games.
 */
export function weakestPhase(rows: PhaseRow[]): PhaseRow | undefined {
  const ok = rows.filter((r) => r.games >= MIN_GAMES && r.gap !== undefined);
  if (ok.length < 2) return undefined;
  const w = ok.reduce((a, b) => (b.gap! < a.gap! || (b.gap === a.gap && errGap(b) > errGap(a)) ? b : a));
  return w.gap! < 0 || (w.gap === 0 && errGap(w) > 0) ? w : undefined;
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
export function thrownGames(rs: MyReview[]): Thrown[] {
  return rs
    .filter((r) => winningPly(r, 'me') !== undefined && r.game.myResult !== 'win')
    .sort((a, b) => (a.game.playedAt < b.game.playedAt ? 1 : -1))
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
