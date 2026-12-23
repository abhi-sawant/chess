import type { RatingPoint } from '../stats';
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

/** Which attempts the statistics look at. */
export type StatScope = 'rated' | 'all';

/**
 * Rated training by default: those puzzles are matched to your rating. Runs start far below it, replays are known
 * already, and puzzles from your own games have no real rating (never used for performance or themes).
 */
export const inScope = (attempts: PuzzleAttempt[], scope: StatScope) =>
  scope === 'all' ? attempts : attempts.filter((a) => a.ratingBefore !== undefined);

const hasRealRating = (a: PuzzleAttempt) => a.mode !== 'mine';

/** Chance to solve a puzzle of this rating (Elo curve). */
export const expectedScore = (rating: number, puzzleRating: number) =>
  1 / (1 + Math.pow(10, (puzzleRating - rating) / 400));

/** Rating performance of a set of attempts: average puzzle rating shifted by the score (lichess-like). */
export function performance(as: Pick<PuzzleAttempt, 'puzzleRating' | 'solved'>[]): number {
  if (!as.length) return 0;
  const avg = as.reduce((s, a) => s + a.puzzleRating, 0) / as.length;
  const score = as.filter((a) => a.solved).length / as.length;
  return Math.round(avg + 800 * (score - 0.5));
}

const clean = (a: PuzzleAttempt) => a.solved && !a.hinted;

/**
 * Per-theme results, most played first, each compared with the score expected from the puzzles' ratings. The rating is
 * yours at the time (`rating` for unrated attempts). How far all your results are from that is added to every
 * expectation, so a rating that has not settled yet doesn't make every theme look weak or strong.
 * Origin/length/goal tags are kept; callers filter.
 */
export function themeStats(all: PuzzleAttempt[], rating = DEFAULT_GLICKO.rating): ThemeStat[] {
  const attempts = all.filter(hasRealRating);
  const chance = attempts.map((a) => expectedScore(a.ratingBefore ?? rating, a.puzzleRating));
  const shift = attempts.reduce((s, a, i) => s + (clean(a) ? 1 : 0) - chance[i], 0) / Math.max(1, attempts.length);
  const by = new Map<string, { played: number; solved: number; exp: number; variance: number }>();
  attempts.forEach((a, i) => {
    const e = Math.min(0.98, Math.max(0.02, chance[i] + shift));
    for (const t of a.themes) {
      let r = by.get(t);
      if (!r) by.set(t, (r = { played: 0, solved: 0, exp: 0, variance: 0 }));
      r.played++;
      if (clean(a)) r.solved++;
      r.exp += e;
      r.variance += e * (1 - e);
    }
  });
  return [...by]
    .map(([theme, r]) => {
      const pct = Math.round((r.solved / r.played) * 100);
      const expPct = Math.round((r.exp / r.played) * 100);
      return {
        theme,
        played: r.played,
        solved: r.solved,
        pct,
        expPct,
        diff: pct - expPct,
        z: (r.solved - r.exp) / Math.sqrt(r.variance),
      };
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

/** Last rated rating of each day, oldest first. */
export function ratingSeries(attempts: PuzzleAttempt[]): RatingPoint[] {
  const m = new Map<string, number>();
  for (const a of [...attempts].sort((x, y) => x.at.localeCompare(y.at))) {
    if (a.ratingAfter !== undefined) m.set(a.at.slice(0, 10), a.ratingAfter);
  }
  return [...m].map(([date, rating]) => ({ date, rating }));
}

export function summary(attempts: PuzzleAttempt[]) {
  const played = attempts.length;
  const real = attempts.filter(hasRealRating);
  const solved = attempts.filter(clean).length;
  const rated = attempts.filter((a) => a.ratingAfter !== undefined).sort((x, y) => x.at.localeCompare(y.at));
  const change = rated.length ? rated[rated.length - 1].ratingAfter! - rated[0].ratingBefore! : 0;
  return {
    played,
    solved,
    pct: played ? Math.round((solved / played) * 100) : 0,
    change,
    /** undefined without a puzzle that has a real rating */
    perf: real.length ? performance(real.map((a) => ({ ...a, solved: clean(a) }))) : undefined,
  };
}
