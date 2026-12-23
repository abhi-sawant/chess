import type { SideClock } from '../db/clockFacts';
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
