import { THINK_LIMITS, type SideClock } from '../db/clockFacts';
import type { GameFact } from '../db/gameFacts';
import { scoreRow, type ScoreRow } from './insights';
import type { MyReview } from './reviewInsights';

/**
 * Clock stats for the Insights Time tab, from the facts' clock summaries (db/clockFacts.ts). Times are read as a share
 * of the starting time, so bullet and rapid games can be put together.
 */

export interface MyClock {
  game: GameFact;
  me: SideClock;
  opp: SideClock;
  base: number;
  inc: number;
}

/** Your side of each game with clocks. */
export function joinClocks(games: GameFact[]): MyClock[] {
  const out: MyClock[] = [];
  for (const g of games) {
    if (!g.clk || !g.myColor || !g.myResult) continue;
    const w = g.myColor === 'white';
    out.push({ game: g, me: w ? g.clk.w : g.clk.b, opp: w ? g.clk.b : g.clk.w, base: g.clk.base, inc: g.clk.inc });
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const pctOf = (n: number, d: number) => (d ? round1((n / d) * 100) : undefined);

export interface TimeSummary {
  games: number;
  /** games in which you / your opponent got into time trouble, percent */
  trouble?: number;
  oppTrouble?: number;
  /** losses on time, and their share of your losses */
  lostOnTime: number;
  lostOnTimePct?: number;
  wonOnTime: number;
}
export function timeSummary(cs: MyClock[]): TimeSummary {
  const losses = cs.filter((c) => c.game.myResult === 'loss');
  const lostOnTime = losses.filter((c) => c.game.termination === 'timeout').length;
  return {
    games: cs.length,
    trouble: pctOf(cs.filter((c) => c.me.low !== undefined).length, cs.length),
    oppTrouble: pctOf(cs.filter((c) => c.opp.low !== undefined).length, cs.length),
    lostOnTime,
    lostOnTimePct: pctOf(lostOnTime, losses.length),
    wonOnTime: cs.filter((c) => c.game.myResult === 'win' && c.game.termination === 'timeout').length,
  };
}

/** Your score by who got into time trouble. */
export function troubleScores(cs: MyClock[]): ScoreRow[] {
  const by = (me: boolean, opp: boolean) =>
    cs.filter((c) => (c.me.low !== undefined) === me && (c.opp.low !== undefined) === opp).map((c) => c.game);
  return [
    scoreRow('none', 'Neither of you', by(false, false)),
    scoreRow('opp', 'Only your opponent', by(false, true)),
    scoreRow('me', 'Only you', by(true, false)),
    scoreRow('both', 'Both of you', by(true, true)),
  ];
}

/** Clock difference at move 20 above which one side counts as ahead, in percent of the starting time. */
const LEAD = 10;
export interface ClockLead {
  /** the games in which both of you made 20 moves */
  games: number;
  /** your score in them, percent */
  pct: number;
  rows: ScoreRow[];
}
/**
 * Your score by the clock at your 20th move: ahead, level or behind your opponent. Games that ended sooner aren't in it
 * and score differently, so here `expPct` and `diff` compare with your average in the games that got there.
 */
export function clockLeadScores(cs: MyClock[]): ClockLead {
  const at20 = cs.filter((c) => c.me.left[1] !== null && c.opp.left[1] !== null);
  const all = scoreRow(
    'all',
    '',
    at20.map((c) => c.game),
  );
  const row = (key: string, label: string, games: GameFact[]): ScoreRow => {
    const r = scoreRow(key, label, games);
    return { ...r, ratedGames: r.games, expPct: all.pct, diff: round1(r.pct - all.pct) };
  };
  const lead = (c: MyClock) => ((c.me.left[1]! - c.opp.left[1]!) / c.base) * 100;
  const by = (test: (c: MyClock) => boolean) => at20.filter(test).map((c) => c.game);
  return {
    games: all.games,
    pct: all.pct,
    rows: [
      row(
        'ahead',
        'Ahead on the clock',
        by((c) => lead(c) > LEAD),
      ),
      row(
        'even',
        'About level',
        by((c) => Math.abs(lead(c)) <= LEAD),
      ),
      row(
        'behind',
        'Behind on the clock',
        by((c) => lead(c) < -LEAD),
      ),
    ],
  };
}

export interface ClockUseRow {
  move: number;
  /** games that reached this move */
  games: number;
  /** average clock left after this move, percent of the starting time (increments can take it over 100) */
  me: number;
  opp: number;
}
/** How much of the clock is left after move 10, 20, 30 and 40, yours and your opponents'. */
export function clockUse(cs: MyClock[]): ClockUseRow[] {
  return [10, 20, 30, 40].flatMap((move, k) => {
    const at = cs.filter((c) => c.me.left[k] !== null && c.opp.left[k] !== null);
    if (!at.length) return [];
    const avg = (f: (c: MyClock) => number) => round1(at.reduce((a, c) => a + f(c), 0) / at.length);
    return [
      {
        move,
        games: at.length,
        me: avg((c) => (c.me.left[k]! / c.base) * 100),
        opp: avg((c) => (c.opp.left[k]! / c.base) * 100),
      },
    ];
  });
}

export interface PressureErrors {
  /** reviewed games with clocks */
  games: number;
  /** your mistakes, misses and blunders per 10 moves with time trouble and without */
  lowPer10?: number;
  normalPer10?: number;
  /** share of your errors made in time trouble, percent */
  lowShare?: number;
  movesLow: number;
}
export function pressureErrors(rs: MyReview[]): PressureErrors {
  let movesLow = 0;
  let errLow = 0;
  let moves = 0;
  let errs = 0;
  let games = 0;
  for (const r of rs) {
    if (r.me.movesLow === undefined) continue;
    games++;
    movesLow += r.me.movesLow;
    errLow += r.me.errLow ?? 0;
    moves += r.me.movesByPhase.reduce((a, b) => a + b, 0);
    errs += r.me.errByPhase.reduce((a, b) => a + b, 0);
  }
  return {
    games,
    movesLow,
    lowPer10: movesLow ? round1((errLow / movesLow) * 10) : undefined,
    normalPer10: moves - movesLow ? round1(((errs - errLow) / (moves - movesLow)) * 10) : undefined,
    lowShare: pctOf(errLow, errs),
  };
}

export interface ThinkRow {
  key: string;
  label: string;
  /** your moves that took this long, without book moves and recaptures */
  moves: number;
  /** mistakes, misses and blunders among them, per 10 moves and as a share of all rows' errors (percent) */
  per10?: number;
  errShare?: number;
  moveShare?: number;
}
const [QUICK] = THINK_LIMITS;
const THINK_LABELS = [
  `Under ${QUICK} s`,
  ...THINK_LIMITS.slice(1).map((l, i) => `${THINK_LIMITS[i]}–${l} s`),
  `${THINK_LIMITS.at(-1)} s or more`,
];
/** How often you go wrong by how long you thought about the move. */
export function thinkStats(rs: MyReview[]): ThinkRow[] {
  const moves = THINK_LABELS.map(() => 0);
  const errs = THINK_LABELS.map(() => 0);
  for (const { me } of rs) {
    me.movesByThink?.forEach((n, k) => (moves[k] += n));
    me.errByThink?.forEach((n, k) => (errs[k] += n));
  }
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  return THINK_LABELS.map((label, k) => ({
    key: String(k),
    label,
    moves: moves[k],
    per10: moves[k] ? round1((errs[k] / moves[k]) * 10) : undefined,
    errShare: pctOf(errs[k], sum(errs)),
    moveShare: pctOf(moves[k], sum(moves)),
  }));
}

/** Reviews with clock times whose facts are from before thinking times were kept: being built again in the background. */
export const thinkPending = (rs: MyReview[]): number =>
  rs.filter(({ me }) => me.movesLow !== undefined && !me.movesByThink).length;

/** Fewest quick and slower moves in a time control for the two to be compared there. */
const MIN_THINK_MOVES = 100;
export interface QuickMoves {
  games: number;
  /** errors per 100 moves: in moves under 3 seconds, and in the slower ones at the same time controls */
  quick: number;
  slow: number;
  /** quick minus slow, and how sure it is (z-score) */
  delta: number;
  z: number;
  /** more than one time control was compared */
  mixed: boolean;
}
/**
 * Your error rate in quick moves against your slower ones. Compared within each time control and weighted by the quick
 * moves there: bullet has both more quick moves and more errors, which says nothing about playing quickly. The errors
 * of one game hang together, so the spread is taken over games, not over moves.
 */
export function quickMoves(rs: MyReview[]): QuickMoves | undefined {
  const byClass = new Map<string, [qm: number, qe: number, sm: number, se: number][]>();
  for (const { game, me } of rs) {
    const [m, e] = [me.movesByThink, me.errByThink];
    if (!m || !e) continue;
    const row: [number, number, number, number] = [m[0], e[0], m[1] + m[2] + m[3], e[1] + e[2] + e[3]];
    const rows = byClass.get(game.timeClass);
    if (rows) rows.push(row);
    else byClass.set(game.timeClass, [row]);
  }
  const groups = [...byClass.values()]
    .map((rows) => ({ rows, sum: [0, 1, 2, 3].map((i) => rows.reduce((a, r) => a + r[i], 0)) }))
    .filter(({ sum }) => sum[0] >= MIN_THINK_MOVES && sum[2] >= MIN_THINK_MOVES);
  const total = groups.reduce((a, g) => a + g.sum[0], 0);
  if (!total) return undefined;
  let quick = 0;
  let slow = 0;
  let spread = 0;
  let games = 0;
  for (const { rows, sum } of groups) {
    const [qm, qe, sm, se] = sum;
    const share = qm / total;
    quick += share * (qe / qm);
    slow += share * (se / sm);
    games += rows.length;
    for (const r of rows) spread += (share * ((r[1] - (r[0] * qe) / qm) / qm - (r[3] - (r[2] * se) / sm) / sm)) ** 2;
  }
  if (!spread) return undefined;
  const delta = quick - slow;
  return {
    games,
    quick: quick * 100,
    slow: slow * 100,
    delta: delta * 100,
    z: delta / Math.sqrt(spread),
    mixed: groups.length > 1,
  };
}

/** Win% (your side) at the end from which a game lost on time counts as lost "in a better position". */
export const BETTER = 60;
/** Reviewed games you lost on time with the better position on the board, newest first. */
export function lostOnTimeBetter(rs: MyReview[]): { game: GameFact; endWin: number }[] {
  return rs
    .flatMap((r) => {
      if (r.game.myResult !== 'loss' || r.game.termination !== 'timeout' || r.fact.endWin === undefined) return [];
      const mine = r.color === 'w' ? r.fact.endWin : 100 - r.fact.endWin;
      return mine >= BETTER ? [{ game: r.game, endWin: round1(mine) }] : [];
    })
    .sort((a, b) => (a.game.playedAt < b.game.playedAt ? 1 : -1));
}
