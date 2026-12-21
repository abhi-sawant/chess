import type { GameFact } from '../db/gameFacts';
import { byLength, byTimeOfDay, byWeekday, repertoire, scoreRow, sessionStats, type ScoreRow } from './insights';
import { conversion, phaseStats, weakestPhase, type MyReview } from './reviewInsights';
import { clockUse, pressureErrors, troubleScores, type MyClock } from './timeInsights';

/**
 * The Insights page's written findings: each candidate compares a group of games with the rest (or with what the
 * ratings predicted), and is kept only when the difference is both large and unlikely to be luck. They are ranked by
 * `weight` (the size of the difference, scaled down while the evidence is thin), so the strongest come first.
 */

export interface Finding {
  id: string;
  text: string;
  /** good news, bad news, or a habit worth knowing */
  tone: 'good' | 'bad' | 'neutral';
  /** the Insights tab that shows it in full */
  tab: 'results' | 'quality' | 'time';
  weight: number;
}

/** Fewest games a group needs before it can carry a finding. */
export const FINDING_MIN = 20;
/** Smallest difference in score worth a sentence, percentage points. */
const MIN_DELTA = 5;
/** How sure a difference must be: about 95%. */
const Z = 1.96;

const r0 = (n: number) => Math.round(n);
const pts = (r: Pick<ScoreRow, 'wins' | 'draws'>) => r.wins + r.draws / 2;

/** Standard error of a score percentage over n games (draws make it a little smaller; ignored). */
const se = (pct: number, n: number) => {
  const p = Math.min(Math.max(pct / 100, 0.05), 0.95);
  return Math.sqrt((p * (1 - p)) / n) * 100;
};

/** Rows added together (score only: the expectation fields are dropped). */
function combine(rows: ScoreRow[]): ScoreRow {
  const r = { key: 'sum', label: '', games: 0, wins: 0, draws: 0, losses: 0, pct: 0, ratedGames: 0 };
  for (const x of rows) {
    r.games += x.games;
    r.wins += x.wins;
    r.draws += x.draws;
    r.losses += x.losses;
  }
  return withPct(r);
}

/** `all` without the games of `group`, which must be a subset of it. */
function minus(all: ScoreRow, group: ScoreRow): ScoreRow {
  return withPct({
    key: 'rest',
    label: '',
    games: all.games - group.games,
    wins: all.wins - group.wins,
    draws: all.draws - group.draws,
    losses: all.losses - group.losses,
    ratedGames: 0,
  });
}

const withPct = (r: Omit<ScoreRow, 'pct'>): ScoreRow => ({ ...r, pct: r.games ? (pts(r) / r.games) * 100 : 0 });

/** A group's score against the rest: the difference and its z-score, or undefined if either side is too small. */
function contrast(group: ScoreRow, other: ScoreRow): { delta: number; z: number } | undefined {
  if (group.games < FINDING_MIN || other.games < FINDING_MIN) return undefined;
  const delta = group.pct - other.pct;
  const z = delta / Math.sqrt(se(group.pct, group.games) ** 2 + se(other.pct, other.games) ** 2);
  return { delta, z };
}

/** A group's score against what its rating gaps predicted. */
function vsExpected(group: ScoreRow): { delta: number; z: number } | undefined {
  if (group.ratedGames < FINDING_MIN || group.diff === undefined || group.expPct === undefined) return undefined;
  return { delta: group.diff, z: group.diff / se(group.expPct, group.ratedGames) };
}

const weight = (c: { delta: number; z: number }) => Math.abs(c.delta) * Math.min(1, Math.abs(c.z) / 3);
const strong = (c: { delta: number; z: number } | undefined): c is { delta: number; z: number } =>
  !!c && Math.abs(c.delta) >= MIN_DELTA && Math.abs(c.z) >= Z;

/** Findings from the game facts. `games` should carry pre-game ratings (`preGameRatings`). */
export function resultFindings(games: GameFact[]): Finding[] {
  const out: Finding[] = [];
  const all = scoreRow('all', 'All', games);
  const push = (f: Omit<Finding, 'weight' | 'tab'> & { tab?: Finding['tab'] }, c: { delta: number; z: number }) =>
    out.push({ tab: 'results', ...f, weight: weight(c) });

  // tilt: the game after two or more losses in a row, against every other next game of a sitting
  const ss = sessionStats(games);
  const after = Object.fromEntries(ss.after.map((r) => [r.key, r]));
  const others = minus(combine(['win', 'draw', 'loss'].map((k) => after[k])), after.loss2);
  const tilt = contrast(after.loss2, others);
  if (strong(tilt) && tilt.delta < 0)
    push(
      {
        id: 'tilt',
        tone: 'bad',
        text: `After two losses in a row you score ${r0(after.loss2.pct)}%, against ${r0(others.pct)}% in your other games of a sitting. A break after two losses could save you points.`,
      },
      tilt,
    );

  // long sittings: the 5th game and later against the first four
  const late = ss.byIndex[4];
  const early = combine(ss.byIndex.slice(0, 4));
  const tired = late && contrast(late, early);
  if (strong(tired))
    push(
      {
        id: 'long-sittings',
        tone: tired.delta < 0 ? 'bad' : 'good',
        text:
          tired.delta < 0
            ? `From the 5th game of a sitting on you score ${r0(late.pct)}%, against ${r0(early.pct)}% in the first four. Shorter sittings may suit you.`
            : `You warm up: from the 5th game of a sitting on you score ${r0(late.pct)}%, against ${r0(early.pct)}% in the first four.`,
      },
      tired,
    );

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
    const cands = rows.flatMap((r) => {
      const c = contrast(r, minus(all, r));
      return strong(c) ? [{ r, c }] : [];
    });
    for (const sign of [1, -1]) {
      const best = cands
        .filter(({ c }) => Math.sign(c.delta) === sign)
        .sort((a, b) => Math.abs(b.c.delta) - Math.abs(a.c.delta))[0];
      if (!best) continue;
      const label = id === 'time-of-day' ? when[best.r.key] : `on ${best.r.label}s`;
      push(
        {
          id: `${id}-${sign > 0 ? 'best' : 'worst'}`,
          tone: sign > 0 ? 'good' : 'bad',
          text: `You score ${r0(best.r.pct)}% ${label}, against ${r0(minus(all, best.r).pct)}% the rest of the time.`,
        },
        best.c,
      );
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
        if (!g.myRating || !g.oppRating) return false;
        const d = g.oppRating - g.myRating;
        return key === 'up' ? d > 25 : d < -25;
      }),
    );
    const c = vsExpected(row);
    if (!strong(c)) continue;
    push(
      {
        id: `strength-${key}`,
        tone: c.delta > 0 ? 'good' : 'bad',
        text: `Against ${label} opponents you score ${r0(Math.abs(c.delta))} points ${c.delta > 0 ? 'above' : 'below'} what the ratings predict (${r0(row.pct)}% against ${r0(row.expPct!)}%, ${row.ratedGames} games).`,
      },
      c,
    );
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
  const col = contrast(white, black);
  if (strong(col))
    push(
      {
        id: 'colour',
        tone: 'neutral',
        text: `You score ${r0(white.pct)}% with White and ${r0(black.pct)}% with Black: your ${col.delta > 0 ? 'Black' : 'White'} games have the most room to grow.`,
      },
      col,
    );

  // openings against expectation: the best and the worst family per colour
  for (const color of ['white', 'black'] as const) {
    const cands = repertoire(games, color, FINDING_MIN).flatMap((r) => {
      const c = vsExpected(r);
      return strong(c) ? [{ r, c }] : [];
    });
    for (const sign of [1, -1]) {
      const pick = cands.filter(({ c }) => Math.sign(c.delta) === sign).sort((a, b) => weight(b.c) - weight(a.c))[0];
      if (!pick) continue;
      push(
        {
          id: `opening-${color}-${sign > 0 ? 'best' : 'worst'}`,
          tone: sign > 0 ? 'good' : 'bad',
          text: `The ${pick.r.label} as ${color === 'white' ? 'White' : 'Black'} scores ${r0(Math.abs(pick.c.delta))} points ${sign > 0 ? 'above' : 'below'} what the ratings predict, over ${pick.r.games} games.`,
        },
        pick.c,
      );
    }
  }

  // short games: opening disasters
  const short = byLength(games)[0];
  const sc = contrast(short, minus(all, short));
  if (strong(sc) && sc.delta < 0 && short.games >= all.games * 0.1)
    push(
      {
        id: 'short-games',
        tone: 'bad',
        text: `Games under 20 moves are ${r0((short.games / all.games) * 100)}% of yours and you score ${r0(short.pct)}% in them: the opening is where many of your games are decided.`,
      },
      sc,
    );

  // losses on time
  const losses = games.filter((g) => g.myResult === 'loss');
  const onTime = losses.filter((g) => g.termination === 'timeout').length;
  if (losses.length >= FINDING_MIN && onTime / losses.length >= 0.15) {
    const share = (onTime / losses.length) * 100;
    out.push({
      id: 'lost-on-time',
      tab: 'time',
      tone: 'bad',
      text: `${r0(share)}% of your losses are on time (${onTime} games).`,
      weight: share / 2,
    });
  }
  return out;
}

/** Findings from your reviewed games. */
export function qualityFindings(rs: MyReview[]): Finding[] {
  if (rs.length < FINDING_MIN) return [];
  const out: Finding[] = [];
  const phases = phaseStats(rs);
  const weak = weakestPhase(phases);
  const best = phases
    .filter((p) => p !== weak && p.errPer10 !== undefined && p.games >= FINDING_MIN)
    .sort((a, b) => a.errPer10! - b.errPer10!)[0];
  if (weak && best && weak.errPer10! >= best.errPer10! * 1.3)
    out.push({
      id: 'weak-phase',
      tab: 'quality',
      tone: 'bad',
      text: `Your ${weak.phase.toLowerCase()} is your weakest phase: ${weak.errPer10} mistakes per 10 moves, against ${best.errPer10} in the ${best.phase.toLowerCase()}.`,
      weight: ((weak.errPer10! - best.errPer10!) / best.errPer10!) * 15,
    });
  const c = conversion(rs);
  if (c.winning >= FINDING_MIN && c.convertedPct !== undefined && c.convertedPct < 80)
    out.push({
      id: 'conversion',
      tab: 'quality',
      tone: 'bad',
      text: `You won ${r0(c.convertedPct)}% of the games where you stood clearly winning: ${c.winning - c.converted} of ${c.winning} got away. Converting is worth practising.`,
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

/** Findings from the clocks (and, for errors in time trouble, the reviews). */
export function timeFindings(cs: MyClock[], rs: MyReview[]): Finding[] {
  const out: Finding[] = [];
  const rows = Object.fromEntries(troubleScores(cs).map((r) => [r.key, r]));
  const c = contrast(rows.me, rows.none);
  if (strong(c) && c.delta < 0)
    out.push({
      id: 'time-trouble',
      tab: 'time',
      tone: 'bad',
      text: `When only you get into time trouble you score ${r0(rows.me.pct)}%, against ${r0(rows.none.pct)}% when neither of you does.`,
      weight: weight(c),
    });
  const at20 = clockUse(cs).find((u) => u.move === 20);
  if (at20 && at20.games >= FINDING_MIN && at20.opp - at20.me >= 8)
    out.push({
      id: 'slow-start',
      tab: 'time',
      tone: 'neutral',
      text: `By move 20 you have ${r0(at20.me)}% of your clock left, your opponents ${r0(at20.opp)}%: you spend more time early on.`,
      weight: (at20.opp - at20.me) / 2,
    });
  const p = pressureErrors(rs);
  if (p.movesLow >= 50 && p.lowPer10 !== undefined && p.normalPer10 && p.lowPer10 >= p.normalPer10 * 1.5)
    out.push({
      id: 'pressure-errors',
      tab: 'time',
      tone: 'bad',
      text: `In time trouble you make ${p.lowPer10} mistakes per 10 moves, against ${p.normalPer10} otherwise.`,
      weight: ((p.lowPer10 - p.normalPer10) / p.normalPer10) * 10,
    });
  return out;
}

/** Every finding, strongest first. */
export function findings(games: GameFact[], rs: MyReview[], cs: MyClock[], n = 5): Finding[] {
  return [...resultFindings(games), ...qualityFindings(rs), ...timeFindings(cs, rs)]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, n);
}
