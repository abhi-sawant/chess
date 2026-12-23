// The Games page's state in its URL, so Back, a reload and a shared link show the same list. To add a filter, add its
// field to `GamesFilter` (gamesQuery.ts), a line to FIELDS here, and its test to `matching` in gamesQuery.ts.
import type { GamesFilter } from './gamesQuery';

export const TIME_CLASSES = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'other'] as const;

interface Field<T> {
  /** its name in the URL */
  param: string;
  /** the value of "no filter", which is left out of the URL */
  none: T;
  /** undefined for text that is not a valid value, which counts as no filter */
  parse: (raw: string) => T | undefined;
}

const choice = <T extends string>(param: string, values: readonly T[]): Field<T | 'all'> => ({
  param,
  none: 'all',
  parse: (raw) => values.find((v) => v === raw),
});
const text = (param: string): Field<string> => ({ param, none: '', parse: (raw) => raw });

const FIELDS: { [K in keyof GamesFilter]: Field<GamesFilter[K]> } = {
  search: text('q'),
  opponent: text('vs'),
  review: choice('review', ['reviewed', 'unreviewed', 'todo']),
  timeClass: choice('time', TIME_CLASSES),
  result: choice('result', ['win', 'loss', 'draw']),
  platform: choice('site', ['chesscom', 'lichess', 'other']),
};
const PAGE = 'page';
const KEYS = Object.keys(FIELDS) as (keyof GamesFilter)[];

export const NO_FILTER = Object.fromEntries(KEYS.map((k) => [k, FIELDS[k].none])) as unknown as GamesFilter;

/** The filter and the page (from 1) a Games URL asks for. */
export function readGamesUrl(params: URLSearchParams): { filter: GamesFilter; page: number } {
  const value = (k: keyof GamesFilter) => {
    const raw = params.get(FIELDS[k].param);
    return (raw === null ? undefined : FIELDS[k].parse(raw)) ?? FIELDS[k].none;
  };
  const page = Number(params.get(PAGE));
  return {
    filter: Object.fromEntries(KEYS.map((k) => [k, value(k)])) as unknown as GamesFilter,
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** The same URL with some values changed. Any change of filter goes back to page 1. */
export function writeGamesUrl(
  params: URLSearchParams,
  change: Partial<GamesFilter> & { page?: number },
): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete(PAGE);
  if (change.page !== undefined && change.page > 1) next.set(PAGE, String(change.page));
  for (const k of KEYS) {
    const v = change[k];
    if (v === undefined) continue;
    if (v === FIELDS[k].none) next.delete(FIELDS[k].param);
    else next.set(FIELDS[k].param, v);
  }
  return next;
}

/** Filters in use, for the count on the phone's Filters button. The search and the opponent are shown beside it. */
export const filterCount = (f: GamesFilter) =>
  KEYS.filter((k) => k !== 'search' && k !== 'opponent' && f[k] !== FIELDS[k].none).length;

/** What the list really shows. To review is a list of its own: the filters its page hides must not thin it out. */
export const effectiveFilter = (f: GamesFilter): GamesFilter =>
  f.review === 'todo' ? { ...NO_FILTER, review: 'todo' } : f;

// ---- where the list was left, for this visit

const scrolls = new Map<string, { body: number; page: number }>();
let last = '';

/** Remembers the list last seen (its URL's search part) and how far its body and the window (phones) were scrolled. */
export function leaveGames(search: string, at?: { body: number; page: number }) {
  last = search;
  if (at) scrolls.set(search, at);
}
export const gamesScroll = (search: string) => scrolls.get(search);

/** Link target that returns to the Games list as it was left. */
export const backToGames = () => ({ to: `/games${last}`, state: { back: true } });
