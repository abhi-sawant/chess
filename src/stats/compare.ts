import type { Filters } from './index';
import { dayStart, localDay } from './dates';

/** The change between the period in view and the one of the same length right before it, for the main figures. */

const addDays = (day: string, n: number) => localDay(dayStart(day, n));
/** Days from `from` to `to`, both counted. */
const daysIn = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

/**
 * The same filters over the days right before those in view: as many of them, up to today when the period runs on.
 * Undefined without a start: there is nothing before all games.
 */
export function previousPeriod(f: Filters, now = Date.now()): (Filters & { from: string; to: string }) | undefined {
  if (!f.from) return undefined;
  const today = localDay(now);
  const to = f.to && f.to < today ? f.to : today;
  if (f.from > to) return undefined;
  return { ...f, from: addDays(f.from, -daysIn(f.from, to)), to: addDays(f.from, -1) };
}
export const periodDays = (f: { from: string; to: string }) => daysIn(f.from, f.to);

/** Fewest values each period needs before the two are compared. */
export const MIN_COMPARED = 30;

export interface Change {
  delta: number;
  /** larger than chance usually makes it (95%) */
  sure: boolean;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const squareError = (xs: number[], m: number) => xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1) / xs.length;

/** Change of an average from the period before, one value per game; undefined when either has too few games. */
export function change(now: number[], before: number[]): Change | undefined {
  if (now.length < MIN_COMPARED || before.length < MIN_COMPARED) return undefined;
  const [a, b] = [mean(now), mean(before)];
  const spread = Math.sqrt(squareError(now, a) + squareError(before, b));
  return { delta: a - b, sure: Math.abs(a - b) > 1.96 * spread };
}

/** One value per item for `change`: 100 where the test holds, 0 where it doesn't, so the average is a percentage. */
export const share = <T>(items: T[], test: (item: T) => boolean) => items.map((x) => (test(x) ? 100 : 0));
