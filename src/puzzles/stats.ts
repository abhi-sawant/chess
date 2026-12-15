import type { RatingPoint } from '../stats';
import type { PuzzleAttempt } from './types';

export interface ThemeStat {
  theme: string;
  played: number;
  solved: number;
  pct: number;
  avgRating: number;
  perf: number;
}

/** Rating performance of a set of attempts: average puzzle rating shifted by the score (lichess-like). */
export function performance(as: Pick<PuzzleAttempt, 'puzzleRating' | 'solved'>[]): number {
  if (!as.length) return 0;
  const avg = as.reduce((s, a) => s + a.puzzleRating, 0) / as.length;
  const score = as.filter((a) => a.solved).length / as.length;
  return Math.round(avg + 800 * (score - 0.5));
}

const clean = (a: PuzzleAttempt) => a.solved && !a.hinted;

/** Per-theme results, most played first. Origin/length/goal tags are kept; callers filter. */
export function themeStats(attempts: PuzzleAttempt[]): ThemeStat[] {
  const by = new Map<string, PuzzleAttempt[]>();
  for (const a of attempts)
    for (const t of a.themes) {
      let l = by.get(t);
      if (!l) by.set(t, (l = []));
      l.push(a);
    }
  return [...by]
    .map(([theme, as]) => {
      const solved = as.filter(clean).length;
      return {
        theme,
        played: as.length,
        solved,
        pct: Math.round((solved / as.length) * 100),
        avgRating: Math.round(as.reduce((s, a) => s + a.puzzleRating, 0) / as.length),
        perf: performance(as.map((a) => ({ puzzleRating: a.puzzleRating, solved: clean(a) }))),
      };
    })
    .sort((a, b) => b.played - a.played);
}

/** Themes clearly below / above your overall performance (at least `min` attempts). */
export function strengths(stats: ThemeStat[], overall: number, min = 3): { weak: ThemeStat[]; strong: ThemeStat[] } {
  const enough = stats.filter((s) => s.played >= min);
  const weak = enough
    .filter((s) => s.perf < overall)
    .sort((a, b) => a.perf - b.perf)
    .slice(0, 8);
  const strong = enough
    .filter((s) => s.perf >= overall)
    .sort((a, b) => b.perf - a.perf)
    .slice(0, 8);
  return { weak, strong };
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
  const solved = attempts.filter(clean).length;
  const rated = attempts.filter((a) => a.ratingAfter !== undefined).sort((x, y) => x.at.localeCompare(y.at));
  const change = rated.length ? rated[rated.length - 1].ratingAfter! - rated[0].ratingBefore! : 0;
  return {
    played,
    solved,
    pct: played ? Math.round((solved / played) * 100) : 0,
    change,
    perf: performance(attempts.map((a) => ({ ...a, solved: clean(a) }))),
  };
}
