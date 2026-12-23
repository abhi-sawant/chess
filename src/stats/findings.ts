import type { GameFact } from '../db/gameFacts';
import type { GamesFilter } from '../gamesQuery';
import { courseHref } from '../openings/courses';
import { UNCLASSIFIED } from '../openings/family';
import { isRatedGame } from './index';
import {
  byLength,
  byTimeOfDay,
  byWeekday,
  mostlyRated,
  repertoire,
  scoreRow,
  sessionStats,
  type InsightGame,
  type ScoreRow,
} from './insights';
import { conversion, phaseStats, reviewBias, weakestPhase, type MyReview, type ReviewBias } from './reviewInsights';
import { clockUse, pressureErrors, quickMoves, troubleScores, type MyClock } from './timeInsights';

/**
 * The Insights page's written findings: each candidate compares a group of games with the rest (or with what the
 * ratings predicted), and is kept only when the difference is both large and unlikely to be luck. Dozens of groups are
 * compared at once, so some would pass a plain 95% test by luck alone: `keep` corrects for how many were tried. The
 * findings are ranked by `weight` (the size of the difference, scaled down while the evidence is thin), so the
 * strongest come first.
 */

export interface Finding {
  id: string;
  text: string;
  /** good news, bad news, or a habit worth knowing */
  tone: 'good' | 'bad' | 'neutral';
  /** the Insights tab that shows it in full */
  tab: 'results' | 'when' | 'openings' | 'quality' | 'time';
  weight: number;
  /**
   * What to do about it: a page of the app, a part of the Results tab (`#id`), or the games it counts. Without one the
   * finding links to its tab.
   */
  action?: { label: string } & ({ to: string } | { games: Partial<GamesFilter> });
}

/** Fewest games a group needs before it can carry a finding. */
export const FINDING_MIN = 20;
/** Smallest difference in score worth a sentence, percentage points. */
const MIN_DELTA = 5;
/** Smallest gap to your opponents' accuracy worth a sentence, points. */
const MIN_ACC_DELTA = 3;
/** Smallest difference between two error rates worth a sentence, errors per 100 moves. */
const MIN_ERR_DELTA = 2;
/** Chance that random results give any finding at all, over every comparison made. */
const ALPHA = 0.05;

const r0 = (n: number) => Math.round(n);
const pts = (r: Pick<ScoreRow, 'wins' | 'draws'>) => r.wins + r.draws / 2;

/** Standard error of a score percentage over n games (draws make it a little smaller; ignored). */
const se = (pct: number, n: number) => {
  const p = Math.min(Math.max(pct / 100, 0.05), 0.95);
  return Math.sqrt((p * (1 - p)) / n) * 100;
};

/** Rows added together, or (`sign` -1) the first without the games of the others, which must be part of it. */
function combine(rows: ScoreRow[], sign: 1 | -1 = 1): ScoreRow {
  const r = { key: 'sum', label: '', games: 0, wins: 0, draws: 0, losses: 0, pct: 0, ratedGames: 0 };
  let exp = 0;
  let diff = 0;
  rows.forEach((x, i) => {
    const k = i ? sign : 1;
    r.games += k * x.games;
    r.wins += k * x.wins;
    r.draws += k * x.draws;
    r.losses += k * x.losses;
    r.ratedGames += k * x.ratedGames;
    exp += k * (x.expPct ?? 0) * x.ratedGames;
    diff += k * (x.diff ?? 0) * x.ratedGames;
  });
  const n = r.ratedGames;
  return {
    ...r,
    pct: r.games ? (pts(r) / r.games) * 100 : 0,
    ...(n > 0 && { expPct: Math.min(100, Math.max(0, exp / n)), diff: diff / n }),
  };
}

/** `all` without the games of `group`, which must be a subset of it. */
const minus = (all: ScoreRow, group: ScoreRow): ScoreRow => combine([all, group], -1);

interface Contrast {
  delta: number;
  z: number;
}

/** A group's score against the rest: the difference and its z-score, or undefined if either side is too small. */
function contrast(group: ScoreRow, other: ScoreRow): Contrast | undefined {
  if (group.games < FINDING_MIN || other.games < FINDING_MIN) return undefined;
  const delta = group.pct - other.pct;
  // the spread of both together: a small group's own spread is too narrow when its score is extreme by luck
  const pooled = combine([group, other]).pct;
  return { delta, z: delta / Math.hypot(se(pooled, group.games), se(pooled, other.games)) };
}

/**
 * A group's score against the rest, for groups that can meet different opponents (late at night, after two losses): both
 * are read against what their rating gaps predicted, so stronger opponents don't pass for bad play. Without ratings the
 * scores themselves are all there is.
 */
function againstRest(group: ScoreRow, rest: ScoreRow): Contrast | undefined {
  if (!mostlyRated(group) || !mostlyRated(rest)) return contrast(group, rest);
  if (group.ratedGames < FINDING_MIN || rest.ratedGames < FINDING_MIN) return undefined;
  const delta = group.diff! - rest.diff!;
  return { delta, z: delta / Math.hypot(se(group.expPct!, group.ratedGames), se(rest.expPct!, rest.ratedGames)) };
}
/** How `againstRest` reads in a sentence: "<you> A <where>, against B <the rest>". */
function scores(group: ScoreRow, rest: ScoreRow): [a: string, b: string] {
  if (!mostlyRated(group) || !mostlyRated(rest)) return [`${r0(group.pct)}%`, `${r0(rest.pct)}%`];
  const off = (r: ScoreRow) => {
    const d = r0(r.diff!);
    return d === 0 ? '' : `${Math.abs(d)} point${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'above' : 'below'}`;
  };
  return [`${off(group)} what the ratings predict`.trim(), off(rest) || 'no difference'];
}

/** A group's score against what its rating gaps predicted. */
function vsExpected(group: ScoreRow): Contrast | undefined {
  if (group.ratedGames < FINDING_MIN || group.diff === undefined || group.expPct === undefined) return undefined;
  return { delta: group.diff, z: group.diff / se(group.expPct, group.ratedGames) };
}

/** An opening's score against your usual one with that colour (`repertoire`), over `total` rated games. */
function vsUsual(group: ScoreRow, total: number): Contrast | undefined {
  const n = group.ratedGames;
  if (n < FINDING_MIN || total - n < FINDING_MIN || group.diff === undefined || group.expPct === undefined)
    return undefined;
  // the opening is part of the average it is compared with
  return { delta: group.diff, z: group.diff / (se(group.expPct, n) * Math.sqrt(1 - n / total)) };
}

const weight = (c: Contrast, size = Math.abs(c.delta)) => size * Math.min(1, Math.abs(c.z) / 3);

/** Chance of a z-score at least this far from 0 by luck (erfc, Numerical Recipes' rational fit). */
function pValue(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + x / 2);
  const poly = [
    -1.26551223, 1.00002368, 0.37409196, 0.09678418, -0.18628806, 0.27886807, -1.13520398, 1.48851587, -0.82215223,
    0.17087277,
  ].reduceRight((a, k) => a * t + k, 0);
  return t * Math.exp(-x * x + poly);
}

type Draft = Omit<Finding, 'weight' | 'tab'> & { tab?: Finding['tab'] };
/** One comparison: every one with enough games counts as a try, whether or not it says anything. */
interface Candidate {
  c?: Contrast;
  /** the sentence, or undefined when this direction is not worth one */
  make: (c: Contrast) => Draft | undefined;
  /** of the candidates that share this, only the strongest in each direction is kept */
  pick?: string;
  minDelta?: number;
  /** the size to rank by, where `delta` is on another scale than a score */
  size?: number;
}

/** The candidates that are large enough and hold up against the number of comparisons made (Holm's method). */
function keep(cands: Candidate[]): Finding[] {
  const tried = cands.flatMap((x) => (x.c ? [{ ...x, c: x.c }] : [])).sort((a, b) => Math.abs(b.c.z) - Math.abs(a.c.z));
  const out: Finding[] = [];
  const best = new Map<string, Finding>();
  for (let i = 0; i < tried.length; i++) {
    const { c, make, pick, minDelta = MIN_DELTA, size } = tried[i];
    if (pValue(c.z) > ALPHA / (tried.length - i)) break;
    if (Math.abs(c.delta) < minDelta) continue;
    const draft = make(c);
    if (!draft) continue;
    const f: Finding = { tab: 'results', ...draft, weight: weight(c, size) };
    if (!pick) {
      out.push(f);
      continue;
    }
    const key = `${pick}${Math.sign(c.delta)}`;
    const had = best.get(key);
    if (!had || f.weight > had.weight) best.set(key, f);
  }
  return [...out, ...best.values()];
}

/** The comparisons made over the game facts. */
function resultCandidates(games: InsightGame[]): Candidate[] {
  const out: Candidate[] = [];
  const all = scoreRow('all', 'All', games);

  // tilt: the game after two or more losses in a row, against every other next game of a sitting
  const ss = sessionStats(games);
  const after = Object.fromEntries(ss.after.map((r) => [r.key, r]));
  const others = minus(combine(['win', 'draw', 'loss'].map((k) => after[k])), after.loss2);
  const tilt = scores(after.loss2, others);
  out.push({
    c: againstRest(after.loss2, others),
    make: (c) =>
      c.delta < 0
        ? {
            id: 'tilt',
            tab: 'when',
            tone: 'bad',
            text: `After two losses in a row you score ${tilt[0]}, against ${tilt[1]} in your other games of a sitting. A break after two losses could save you points.`,
          }
        : undefined,
  });

  // long sittings: the 5th game and later against the first four
  const late = ss.byIndex[4];
  const early = combine(ss.byIndex.slice(0, 4));
  const long = scores(late, early);
  out.push({
    c: againstRest(late, early),
    make: (c) => ({
      id: 'long-sittings',
      tab: 'when',
      tone: c.delta < 0 ? 'bad' : 'good',
      text:
        c.delta < 0
          ? `From the 5th game of a sitting on you score ${long[0]}, against ${long[1]} in the first four. Shorter sittings may suit you.`
          : `You warm up: from the 5th game of a sitting on you score ${long[0]}, against ${long[1]} in the first four.`,
    }),
  });

  // time of day and weekday: the best and the worst against the rest
  const when: Record<string, string> = {
    '0': 'at night',
    '6': 'in the morning',
    '12': 'in the afternoon',
    '18': 'in the evening',
  };
  for (const [id, rows] of [
    ['time-of-day', byTimeOfDay(games)],
    ['weekday', byWeekday(games)],
  ] as const) {
    for (const r of rows) {
      const rest = minus(all, r);
      const label = id === 'time-of-day' ? when[r.key] : `on ${r.label}s`;
      const [a, b] = scores(r, rest);
      out.push({
        c: againstRest(r, rest),
        pick: id,
        make: (c) => ({
          id: `${id}-${c.delta > 0 ? 'best' : 'worst'}`,
          tab: 'when',
          tone: c.delta > 0 ? 'good' : 'bad',
          text: `You score ${a} ${label}, against ${b} the rest of the time.`,
        }),
      });
    }
  }

  // opponents' strength: higher- and lower-rated opponents, against what the ratings predicted
  for (const [key, label] of [
    ['up', 'higher-rated'],
    ['down', 'lower-rated'],
  ] as const) {
    const row = scoreRow(
      key,
      label,
      games.filter((g) => {
        if (!g.myRating || !g.oppRating || !isRatedGame(g)) return false;
        const d = g.oppRating - g.myRating;
        return key === 'up' ? d > 25 : d < -25;
      }),
    );
    out.push({
      c: vsExpected(row),
      make: (c) => ({
        id: `strength-${key}`,
        tone: c.delta > 0 ? 'good' : 'bad',
        text: `Against ${label} opponents you score ${r0(Math.abs(c.delta))} points ${c.delta > 0 ? 'above' : 'below'} what the ratings predict (${r0(row.pct)}% against ${r0(row.expPct!)}%, ${row.ratedGames} games).`,
        action: { label: key === 'up' ? 'See your best wins' : 'See your worst losses', to: '#upsets' },
      }),
    });
  }

  // colour
  const white = scoreRow(
    'w',
    'White',
    games.filter((g) => g.myColor === 'white'),
  );
  const black = scoreRow(
    'b',
    'Black',
    games.filter((g) => g.myColor === 'black'),
  );
  out.push({
    c: contrast(white, black),
    make: (c) => ({
      id: 'colour',
      tone: 'neutral',
      text: `You score ${r0(white.pct)}% with White and ${r0(black.pct)}% with Black: your ${c.delta > 0 ? 'Black' : 'White'} games have the most room to grow.`,
      action: {
        label: `See your losses as ${c.delta > 0 ? 'Black' : 'White'}`,
        games: { color: c.delta > 0 ? 'black' : 'white', result: 'loss' },
      },
    }),
  });

  // openings against your usual score with that colour: the best and the worst family per colour
  for (const [color, total] of [
    ['white', white.ratedGames],
    ['black', black.ratedGames],
  ] as const) {
    const name = color === 'white' ? 'White' : 'Black';
    for (const r of repertoire(games, color, FINDING_MIN).filter((o) => o.key !== UNCLASSIFIED.family))
      out.push({
        c: vsUsual(r, total),
        pick: `opening-${color}`,
        make: (c) => ({
          id: `opening-${color}-${c.delta > 0 ? 'best' : 'worst'}`,
          tab: 'openings',
          tone: c.delta > 0 ? 'good' : 'bad',
          text: `The ${r.label} as ${name} scores ${r0(Math.abs(c.delta))} points ${c.delta > 0 ? 'above' : 'below'} your usual as ${name}, allowing for your opponents' ratings (${r.games} games).`,
          action:
            c.delta > 0
              ? { label: 'See these games', games: { color, opening: r.label } }
              : { label: 'Learn this opening', to: courseHref(r.label, undefined, color) },
        }),
      });
  }

  // short games: opening disasters
  const short = byLength(games)[0];
  if (short.games >= all.games * 0.1)
    out.push({
      c: contrast(short, minus(all, short)),
      make: (c) =>
        c.delta < 0
          ? {
              id: 'short-games',
              tone: 'bad',
              text: `Games under 20 moves are ${r0((short.games / all.games) * 100)}% of yours and you score ${r0(short.pct)}% in them: the opening is where many of your games are decided.`,
              action: { label: 'Practise your openings', to: '/openings/learn' },
            }
          : undefined,
    });
  return out;
}

/** What the game facts say without a comparison. */
function resultNotes(games: GameFact[]): Finding[] {
  const losses = games.filter((g) => g.myResult === 'loss');
  const onTime = losses.filter((g) => g.termination === 'timeout').length;
  if (losses.length < FINDING_MIN || onTime / losses.length < 0.15) return [];
  const share = (onTime / losses.length) * 100;
  return [
    {
      id: 'lost-on-time',
      tab: 'time',
      tone: 'bad',
      text: `${r0(share)}% of your losses are on time (${onTime} games).`,
      action: { label: 'See these games', games: { result: 'loss', ending: 'timeout' } },
      weight: share / 2,
    },
  ];
}

/** Findings from the game facts. `games` should carry pre-game ratings and sittings (`preGameRatings`, `withSittings`). */
export function resultFindings(games: InsightGame[]): Finding[] {
  return [...keep(resultCandidates(games)), ...resultNotes(games)];
}

/** Your accuracy against your opponents' in each phase; only the phase where you lose most ground gets a sentence. */
function qualityCandidates(rs: MyReview[]): Candidate[] {
  const phases = phaseStats(rs);
  const weak = weakestPhase(phases);
  return phases.map((p) => ({
    c: p.games >= FINDING_MIN && p.gap !== undefined && p.gapZ ? { delta: p.gap, z: p.gapZ } : undefined,
    minDelta: MIN_ACC_DELTA,
    make: () =>
      p === weak
        ? {
            id: 'weak-phase',
            tab: 'quality',
            tone: 'bad',
            text: `You lose most ground in the ${p.phase.toLowerCase()}: your accuracy there is ${r0(p.acc!)}, your opponents' ${r0(p.oppAcc!)}.`,
            action: { label: `Solve ${p.phase.toLowerCase()} puzzles`, to: `/puzzles/train/${p.phase.toLowerCase()}` },
          }
        : undefined,
  }));
}

/** How you do in winning and losing positions; says nothing when the reviewed games are mostly wins or losses. */
function qualityNotes(rs: MyReview[], bias: ReviewBias | undefined): Finding[] {
  if (rs.length < FINDING_MIN || bias) return [];
  const out: Finding[] = [];
  const c = conversion(rs);
  if (c.winning >= FINDING_MIN && c.convertedPct !== undefined && c.convertedPct < 80)
    out.push({
      id: 'conversion',
      tab: 'quality',
      tone: 'bad',
      text: `You won ${r0(c.convertedPct)}% of the games where you stood clearly winning: ${c.winning - c.converted} of ${c.winning} got away.`,
      action: { label: 'See the games that got away', to: '/insights?tab=quality' },
      weight: (80 - c.convertedPct) / 1.5,
    });
  if (c.losing >= FINDING_MIN && c.savedPct !== undefined && c.savedPct >= 30)
    out.push({
      id: 'resilience',
      tab: 'quality',
      tone: 'good',
      text: `You fight back: you saved ${r0(c.savedPct)}% of the games where your opponent stood clearly winning.`,
      weight: (c.savedPct - 20) / 2,
    });
  return out;
}

function timeCandidates(cs: MyClock[], rs: MyReview[]): Candidate[] {
  const q = quickMoves(rs);
  const rows = Object.fromEntries(troubleScores(cs).map((r) => [r.key, r]));
  return [
    {
      c: contrast(rows.me, rows.none),
      make: (c) =>
        c.delta < 0
          ? {
              id: 'time-trouble',
              tab: 'time',
              tone: 'bad',
              text: `When only you get into time trouble you score ${r0(rows.me.pct)}%, against ${r0(rows.none.pct)}% when neither of you does.`,
              action: { label: 'See these games', games: { trouble: 'onlyMe' } },
            }
          : undefined,
    },
    // slower moves going wrong more often is no news: those are the hard positions
    {
      c: q && q.games >= FINDING_MIN ? { delta: q.delta, z: q.z } : undefined,
      minDelta: MIN_ERR_DELTA,
      size: q && q.slow ? ((q.quick - q.slow) / q.slow) * 10 : undefined,
      make: (c) =>
        c.delta > 0
          ? {
              id: 'quick-moves',
              tab: 'time',
              tone: 'bad',
              text: `In moves played in under 3 seconds you make ${(q!.quick / 10).toFixed(1)} mistakes per 10, against ${(q!.slow / 10).toFixed(1)} in your slower moves${q!.mixed ? ' at the same time controls' : ''}.`,
              action: { label: 'Practise your mistakes', to: '/puzzles/train/mine' },
            }
          : undefined,
    },
  ];
}

/** Clock habits, and (from the reviews) errors in time trouble. */
function timeNotes(cs: MyClock[], rs: MyReview[]): Finding[] {
  const out: Finding[] = [];
  const at20 = clockUse(cs).find((u) => u.move === 20);
  if (at20 && at20.games >= FINDING_MIN && at20.opp - at20.me >= 8)
    out.push({
      id: 'slow-start',
      tab: 'time',
      tone: 'neutral',
      text: `By move 20 you have ${r0(at20.me)}% of your clock left, your opponents ${r0(at20.opp)}%: you spend more time early on.`,
      action: { label: 'Practise your openings', to: '/openings/learn' },
      weight: (at20.opp - at20.me) / 2,
    });
  const p = pressureErrors(rs);
  if (p.movesLow >= 50 && p.lowPer10 !== undefined && p.normalPer10 && p.lowPer10 >= p.normalPer10 * 1.5)
    out.push({
      id: 'pressure-errors',
      tab: 'time',
      tone: 'bad',
      text: `In time trouble you make ${p.lowPer10.toFixed(1)} mistakes per 10 moves, against ${p.normalPer10.toFixed(1)} otherwise.`,
      action: { label: 'Play Puzzle Storm', to: '/puzzles/storm' },
      weight: ((p.lowPer10 - p.normalPer10) / p.normalPer10) * 10,
    });
  return out;
}

/** Every finding, strongest first. `rs` are the reviewed ones of `games`. */
export function findings(games: InsightGame[], rs: MyReview[], cs: MyClock[], n = 5): Finding[] {
  const bias = reviewBias(games, rs);
  return [
    ...keep([...resultCandidates(games), ...(bias ? [] : qualityCandidates(rs)), ...timeCandidates(cs, rs)]),
    ...resultNotes(games),
    ...qualityNotes(rs, bias),
    ...timeNotes(cs, rs),
  ]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, n);
}
