import type { RatingPoint } from '../stats';
import type { PuzzleDay } from './days';
import { DEFAULT_GLICKO } from './glicko';
import type { PuzzleAttempt } from './types';

export interface ThemeStat {
  theme: string;
  played: number;
  solved: number;
  pct: number;
  /** % you would be expected to solve, from the puzzles' ratings and your own overall results */
  expPct: number;
  /** solved minus expected, in percentage points */
  diff: number;
  /** `diff` in standard errors: how sure it is */
  z: number;
}

/**
 * Which attempts the statistics look at. Rated training by default: those puzzles are matched to your rating. Runs start
 * far below it, replays are known already, and puzzles from your own games have no real rating (never used for
 * performance or themes).
 */
export type StatScope = 'rated' | 'all';

/** [played, solved, sum of the chances to solve each, sum of their squares] */
type ThemeTotals = [number, number, number, number];

/** Everything the statistics need from a set of attempts. Totals of several days can be added up (`sumTotals`). */
export interface PuzzleTotals {
  played: number;
  solved: number;
  /** puzzles with a real rating: how many, solved, and the sums of their ratings and of the chances to solve them */
  real: { n: number; solved: number; rating: number; chance: number };
  themes: Record<string, ThemeTotals>;
}

export const noTotals = (): PuzzleTotals => ({
  played: 0,
  solved: 0,
  real: { n: 0, solved: 0, rating: 0, chance: 0 },
  themes: {},
});

/** Puzzles from your own games have no rating of their own, and one seen before is easier than its rating. */
const hasRealRating = (a: PuzzleAttempt) => a.mode !== 'mine' && a.mode !== 'review' && a.mode !== 'set';
const clean = (a: PuzzleAttempt) => a.solved && !a.hinted;

/** Chance to solve a puzzle of this rating (Elo curve). */
export const expectedScore = (rating: number, puzzleRating: number) =>
  1 / (1 + Math.pow(10, (puzzleRating - rating) / 400));

/** `rating`: yours, for attempts that don't say (unrated ones). */
export function addAttempt(t: PuzzleTotals, a: PuzzleAttempt, rating: number): void {
  const won = clean(a) ? 1 : 0;
  t.played++;
  t.solved += won;
  if (!hasRealRating(a)) return;
  const chance = expectedScore(a.ratingBefore ?? rating, a.puzzleRating);
  t.real.n++;
  t.real.solved += won;
  t.real.rating += a.puzzleRating;
  t.real.chance += chance;
  for (const k of a.themes) {
    const r = (t.themes[k] ??= [0, 0, 0, 0]);
    r[0]++;
    r[1] += won;
    r[2] += chance;
    r[3] += chance * chance;
  }
}

export function totalsOf(attempts: PuzzleAttempt[], rating = DEFAULT_GLICKO.rating): PuzzleTotals {
  const t = noTotals();
  for (const a of attempts) addAttempt(t, a, rating);
  return t;
}

export function sumTotals(list: PuzzleTotals[]): PuzzleTotals {
  const out = noTotals();
  for (const t of list) {
    out.played += t.played;
    out.solved += t.solved;
    for (const k of ['n', 'solved', 'rating', 'chance'] as const) out.real[k] += t.real[k];
    for (const [k, r] of Object.entries(t.themes)) {
      const o = (out.themes[k] ??= [0, 0, 0, 0]);
      r.forEach((v, i) => (o[i] += v));
    }
  }
  return out;
}

/** Rating performance: average puzzle rating shifted by the score (lichess-like). undefined without real ratings. */
export function performance({ real }: Pick<PuzzleTotals, 'real'>): number | undefined {
  return real.n ? Math.round(real.rating / real.n + 800 * (real.solved / real.n - 0.5)) : undefined;
}

/**
 * Per-theme results, most played first, each compared with the score expected from the puzzles' ratings and yours at the
 * time. How far all your results are from that is added to every expectation, so a rating that has not settled yet
 * doesn't make every theme look weak or strong. Origin/length/goal tags are kept; callers filter.
 */
export function themeStats({ real, themes }: Pick<PuzzleTotals, 'real' | 'themes'>): ThemeStat[] {
  const shift = (real.solved - real.chance) / Math.max(1, real.n);
  return Object.entries(themes)
    .map(([theme, [played, solved, chance, squares]]) => {
      const exp = Math.min(0.98 * played, Math.max(0.02 * played, chance + shift * played));
      // the sum of e(1 - e) with e = chance + shift, never below that of a near-certain result
      const variance = Math.max(0.0196 * played, exp - (squares + 2 * shift * chance + shift * shift * played));
      const pct = Math.round((solved / played) * 100);
      const expPct = Math.round((exp / played) * 100);
      return { theme, played, solved, pct, expPct, diff: pct - expPct, z: (solved - exp) / Math.sqrt(variance) };
    })
    .sort((a, b) => b.played - a.played);
}

/** What a theme needs before it is called weak or strong: this many puzzles, a gap this big (points) and ~95% sure. */
export const MIN_THEME = 10;
const MIN_GAP = 10;
const MIN_Z = 1.96;

export const themeVerdict = (s: ThemeStat): 'weak' | 'strong' | undefined =>
  s.played < MIN_THEME || Math.abs(s.diff) < MIN_GAP || Math.abs(s.z) < MIN_Z
    ? undefined
    : s.diff < 0
      ? 'weak'
      : 'strong';

/** Themes clearly below / above the score expected of you, largest gap first. */
export function strengths(stats: ThemeStat[]): { weak: ThemeStat[]; strong: ThemeStat[] } {
  const pick = (v: 'weak' | 'strong') =>
    stats
      .filter((s) => themeVerdict(s) === v)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
      .slice(0, 8);
  return { weak: pick('weak'), strong: pick('strong') };
}

type DayRating = Pick<PuzzleDay, 'day' | 'before' | 'after'>;

/** The rating at the end of each day with rated puzzles, oldest first. */
export const ratingSeries = (days: DayRating[]): RatingPoint[] =>
  days.filter((d) => d.after !== undefined).map((d) => ({ date: d.day, rating: d.after! }));

/** How far the rating moved over these days. */
export function ratingChange(days: DayRating[]): number {
  const rated = days.filter((d) => d.after !== undefined);
  return rated.length ? rated[rated.length - 1].after! - rated[0].before! : 0;
}

/** The rating after each puzzle of one day, for the chart while there is only one: the start, then every result. */
export function ratingSteps(attempts: PuzzleAttempt[]): number[] {
  const rated = attempts.filter((a) => a.ratingAfter !== undefined).sort((a, b) => a.at.localeCompare(b.at));
  return rated.length ? [rated[0].ratingBefore!, ...rated.map((a) => a.ratingAfter!)] : [];
}
