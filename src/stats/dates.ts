import type { GameFact } from '../db/gameFacts';
import { isDayOnly } from '../import/dates';

/**
 * Calendar days in the browser's time zone. `playedAt` is UTC, so its first ten characters are the wrong day (and in
 * the last hours of a month or year the wrong month) for most players: every stat by day, month or date range uses these.
 */
/** Whether a game's day, or at least its month, is known (import/dates.ts); an undated one is stored as very old. */
type Dated = Pick<GameFact, 'partialDate'>;
export const hasDay = (g: Dated) => !g.partialDate;
export const hasMonth = (g: Dated) => !g.partialDate || g.partialDate === 'month';
export const hasDate = (g: Dated) => g.partialDate !== 'none';

/** Whether the hour is known too. */
export const hasTime = (g: Dated & Pick<GameFact, 'playedAt'>) => hasDay(g) && !isDayOnly(g.playedAt);

const two = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD of a moment. */
export function localDay(at: string | number): string {
  if (typeof at === 'string' && isDayOnly(at)) return at.slice(0, 10);
  const d = new Date(at);
  return `${String(d.getFullYear()).padStart(4, '0')}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
/** YYYY-MM of a moment. */
export const localMonth = (at: string | number) => localDay(at).slice(0, 7);

/** First and last day of a month (YYYY-MM), as the dates of a filter. */
export function monthDays(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, to: `${month}-${two(new Date(y, m, 0).getDate())}` };
}

/** Day of the week of a moment, 0 for Sunday. */
export const weekday = (at: string) => (isDayOnly(at) ? new Date(at).getUTCDay() : new Date(at).getDay());

/** Whether a game was played on or after `from` and before `end` (`dayStart` moments, '' for no limit). */
export function inDays(at: string, from: string, end: string): boolean {
  // a game with a day but no time has no moment to compare
  if (isDayOnly(at)) return (!from || localDay(at) >= localDay(from)) && (!end || localDay(at) < localDay(end));
  return (!from || at >= from) && (!end || at < end);
}

/** The moment (ISO, to compare with `playedAt`) a day starts, or the one `plus` days later; '' for a day that isn't one. */
export function dayStart(day: string, plus = 0): string {
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) ?? [];
  if (!y) return '';
  const at = new Date(0);
  at.setHours(0, 0, 0, 0);
  at.setFullYear(+y, +m - 1, +d + plus);
  return at.toISOString();
}
