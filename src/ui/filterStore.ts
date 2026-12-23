import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { dayLabel, isRealDate } from '../import/dates';
import { gamesHref, statsGames } from '../gamesFilter';
import type { GamesFilter } from '../gamesQuery';
import type { Filters } from '../stats';
import { periodDays } from '../stats/compare';
import { localDay } from '../stats/dates';
import { PLATFORM_LABEL } from './reviewQueue';

/**
 * The filters shared by the Overview and Insights pages (time control, site, colour, rated games, dates). They live in
 * the page's URL, so a reload or a bookmark keeps them. The last ones used are also carried in a module store, so moving
 * between the two pages by a plain link keeps them too.
 */
export const RANGES = [
  ['all', 'All time'],
  ['30', 'Last 30 days'],
  ['90', 'Last 3 months'],
  ['365', 'Last 12 months'],
  ['custom', 'Custom dates'],
] as const;
export type Range = (typeof RANGES)[number][0];

export interface StatsFilterState extends Pick<Filters, 'platform' | 'timeClass' | 'color' | 'rated'> {
  range: Range;
  /** YYYY-MM-DD, for the custom range */
  from?: string;
  to?: string;
}
export const NO_STATS_FILTER: StatsFilterState = { range: 'all' };

const PLATFORMS = ['chesscom', 'lichess', 'other'] as const;
const TIMES = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'other'] as const;
const COLORS = ['white', 'black'] as const;
const PARAMS = ['time', 'site', 'color', 'rated', 'range', 'from', 'to'];

/** A day that exists, in a four-digit year; a date field gives year 0002 while 2024 is being typed. */
export const isWholeDay = (v: string) => /^[1-9]\d{3}-\d{2}-\d{2}$/.test(v) && isRealDate(v);

/** The filters in a URL; anything that is not a valid value counts as no filter. */
export function readStatsUrl(params: URLSearchParams): StatsFilterState {
  const one = <T extends string>(name: string, values: readonly T[]) => values.find((v) => v === params.get(name));
  const day = (name: string) => {
    const v = params.get(name) ?? '';
    return isWholeDay(v) ? v : undefined;
  };
  const range =
    one(
      'range',
      RANGES.map(([r]) => r),
    ) ?? 'all';
  return {
    timeClass: one('time', TIMES),
    platform: one('site', PLATFORMS),
    color: one('color', COLORS),
    rated: params.get('rated') === '1' || undefined,
    range,
    ...(range === 'custom' && { from: day('from'), to: day('to') }),
  };
}

/** The same URL with these filters instead of the ones it has. */
export function writeStatsUrl(params: URLSearchParams, s: StatsFilterState): URLSearchParams {
  const next = new URLSearchParams(params);
  const custom = s.range === 'custom';
  const values = [
    s.timeClass,
    s.platform,
    s.color,
    s.rated && '1',
    s.range === 'all' ? undefined : s.range,
    custom ? s.from : undefined,
    custom ? s.to : undefined,
  ];
  PARAMS.forEach((p, i) => {
    const v = values[i];
    if (v) next.set(p, v);
    else next.delete(p);
  });
  return next;
}

export const isFiltered = (s: StatsFilterState) =>
  !!(s.platform || s.timeClass || s.color || s.rated || s.range !== 'all');

/** The filters in words, for a page they leave empty: "Blitz, Lichess, as White, last 30 days". */
export function filterNames(s: StatsFilterState): string {
  const day = (d: string) => dayLabel({ playedAt: `${d}T00:00:00Z` });
  const range = RANGES.find(([r]) => r === s.range)![1].toLowerCase();
  const dates = [s.from && `from ${day(s.from)}`, s.to && `to ${day(s.to)}`].filter(Boolean).join(' ');
  return [
    s.timeClass && s.timeClass[0].toUpperCase() + s.timeClass.slice(1),
    s.platform && PLATFORM_LABEL[s.platform],
    s.color && (s.color === 'white' ? 'as White' : 'as Black'),
    s.rated && 'rated only',
    s.range === 'custom' ? dates : s.range !== 'all' && range,
  ]
    .filter(Boolean)
    .join(', ');
}

/** What `applyFilters` takes. */
export function toFilters({ range, from, to, ...rest }: StatsFilterState, now = Date.now()): Filters {
  if (range === 'all') return rest;
  if (range === 'custom') return { ...rest, from, to };
  return { ...rest, from: localDay(now - Number(range) * 86_400_000) };
}

/** The name of the period before the one in view (`previousPeriod`), to follow "from" or "in". */
export function previousName(range: Range, before: { from: string; to: string }): string {
  if (range !== 'custom') return `the previous ${RANGES.find(([r]) => r === range)![1].replace('Last ', '')}`;
  const n = periodDays(before);
  return n === 1 ? 'the day before' : `the ${n.toLocaleString()} days before`;
}

let carried = NO_STATS_FILTER;
const subs = new Set<() => void>();
function carry(next: StatsFilterState) {
  carried = next;
  subs.forEach((s) => s());
}
function subscribe(fn: () => void) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

export function useStatsFilters() {
  const [params, setParams] = useSearchParams();
  const last = useSyncExternalStore(subscribe, () => carried);
  const state = useMemo(() => {
    const own = readStatsUrl(params);
    return isFiltered(own) ? own : last;
  }, [params, last]);
  const f = useMemo(() => toFilters(state), [state]);
  const set = (change: Partial<StatsFilterState>) => {
    const next = { ...state, ...change };
    carry(next);
    setParams((p) => writeStatsUrl(p, next), { replace: true });
  };
  return {
    f,
    state,
    set,
    filtered: isFiltered(state),
    reset: () => {
      carry(NO_STATS_FILTER);
      setParams((p) => writeStatsUrl(p, NO_STATS_FILTER), { replace: true });
    },
  };
}

/** Links to the Games list for numbers counted over the page's filters, with what else the number was made with. */
export function useGamesHref(): (more?: Partial<GamesFilter>) => string {
  const { f } = useStatsFilters();
  return (more) => gamesHref({ ...statsGames(f), ...more });
}

/** Keeps the URL and the carried filters in step; for the one component that shows the controls. */
export function useCarriedFilters(on = true) {
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (!on) return;
    const own = readStatsUrl(params);
    if (isFiltered(own)) carry(own);
    else if (isFiltered(carried)) setParams(writeStatsUrl(params, carried), { replace: true });
  }, [on, params, setParams]);
}
