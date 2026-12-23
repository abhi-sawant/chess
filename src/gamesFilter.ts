// The Games page's state in its URL, so Back, a reload and a shared link show the same list. To add a filter, add its
// field to `GamesFilter` (gamesQuery.ts), a line to FIELDS here, and its test to `matching` in gamesQuery.ts.
import type { Termination } from './db/schema';
import type { GamesFilter } from './gamesQuery';
import type { Filters } from './stats';
import { SHAPES } from './stats/gameShape';
import { readPattern } from './stats/patterns';
import { isRealDate } from './import/dates';

export const TIME_CLASSES = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'other'] as const;

export const ENDINGS: readonly Termination[] = [
  'resignation',
  'checkmate',
  'timeout',
  'abandoned',
  'agreement',
  'repetition',
  'stalemate',
  'insufficient',
  'fifty',
  'other',
];
/** Who got into time trouble. `me` and `opp` whatever the other did; `onlyMe` and `onlyOpp` when the other did not. */
export const TROUBLE = ['me', 'opp', 'onlyMe', 'onlyOpp', 'both', 'neither'] as const;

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

/** a day that exists, in a four-digit year (a date field gives year 0002 while 2024 is typed) */
const day = (param: string): Field<string> => ({
  param,
  none: '',
  parse: (raw) => (/^[1-9]\d{3}-\d{2}-\d{2}$/.test(raw) && isRealDate(raw) ? raw : undefined),
});

const EPD = /^[1-8pnbrqkPNBRQK]+(\/[1-8pnbrqkPNBRQK]+){7} [wb] (-|[KQkq]+) (-|[a-h][36])$/;

const FIELDS: { [K in keyof GamesFilter]: Field<GamesFilter[K]> } = {
  search: text('q'),
  opponent: text('vs'),
  review: choice('review', ['reviewed', 'unreviewed', 'todo']),
  timeClass: choice('time', TIME_CLASSES),
  result: choice('result', ['win', 'loss', 'draw']),
  platform: choice('site', ['chesscom', 'lichess', 'other']),
  color: choice('color', ['white', 'black']),
  from: day('from'),
  to: day('to'),
  ending: choice('ending', ENDINGS),
  opening: text('opening'),
  variation: text('line'),
  trouble: choice('trouble', TROUBLE),
  shape: choice('shape', SHAPES),
  pattern: { param: 'pattern', none: '', parse: (raw) => (readPattern(raw) ? raw : undefined) },
  position: { param: 'pos', none: '', parse: (raw) => (EPD.test(raw) ? raw : undefined) },
  rated: choice('rated', ['yes', 'no']),
  star: choice('star', ['yes']),
  notes: choice('notes', ['yes']),
  mine: choice('mine', ['yes', 'no']),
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

/**
 * Link to the Games list with these filters: what a number on another page opens. The list then has exactly the games
 * that were counted, so give every filter the number was made with: `gamesHref({ ...statsGames(f), color: 'black' })`.
 */
export function gamesHref(filters: Partial<GamesFilter>): string {
  const q = writeGamesUrl(new URLSearchParams(), filters).toString();
  return q ? `/games?${q}` : '/games';
}

/** The filters of the statistics pages, which count only your own games (`applyFilters`), as Games filters. */
export const statsGames = (f: Filters = {}): Partial<GamesFilter> => ({
  mine: 'yes',
  platform: f.platform,
  timeClass: f.timeClass,
  color: f.color,
  from: f.from,
  to: f.to,
  rated: f.rated ? 'yes' : undefined,
});

/** Filters in use, for the count on the phone's Filters button that hides them. The others are shown beside it. */
export const filterCount = (f: GamesFilter) =>
  (['review', 'timeClass', 'result', 'platform'] as const).filter((k) => f[k] !== FIELDS[k].none).length;

/** What the list really shows. To review is a list of its own: the filters its page hides must not thin it out. */
export const effectiveFilter = (f: GamesFilter): GamesFilter =>
  f.review === 'todo' ? { ...NO_FILTER, review: 'todo' } : f;

// ---- where the list was left, for this visit

const scrolls = new Map<string, { body: number; page: number }>();
let last = '';
let visits = 0;

/** Remembers the list last seen (its URL's search part) and how far its body and the window (phones) were scrolled. */
export function leaveGames(search: string, at?: { body: number; page: number }) {
  last = search;
  visits++;
  if (at) scrolls.set(search, at);
}
export const gamesScroll = (search: string) => scrolls.get(search);

/** The list last seen in this visit, with a number that is new each time it was opened; undefined before the first. */
export const lastGamesList = () => (visits ? { search: last, visit: visits } : undefined);

/** Link target that returns to the Games list as it was left. */
export const backToGames = () => ({ to: `/games${last}`, state: { back: true } });
