import { useSyncExternalStore } from 'react';
import type { Filters } from '../stats';

/**
 * The filters shared by the Overview and Insights pages (time control, site, colour, date range). They live in a
 * module store for this page view, so moving between the two pages keeps them; a reload starts from "all".
 */
export const RANGES = [
  ['all', 'All time'],
  ['30', 'Last 30 days'],
  ['90', 'Last 3 months'],
  ['365', 'Last 12 months'],
] as const;

export interface StatsFilterState {
  f: Filters;
  range: string;
}
let state: StatsFilterState = { f: {}, range: 'all' };
const subs = new Set<() => void>();
function setState(next: StatsFilterState) {
  state = next;
  subs.forEach((s) => s());
}
function subscribe(fn: () => void) {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

function daysAgo(n: number) {
  return new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
}

export function resetStatsFilters() {
  setState({ f: {}, range: 'all' });
}

export function useStatsFilters() {
  const s = useSyncExternalStore(subscribe, () => state);
  return {
    ...s,
    filtered: !!(s.f.platform || s.f.timeClass || s.f.color || s.range !== 'all'),
    reset: resetStatsFilters,
  };
}

export const setKey = (k: keyof Filters, v: string) => setState({ ...state, f: { ...state.f, [k]: v || undefined } });
export const pickRange = (v: string) =>
  setState({ range: v, f: { ...state.f, from: v === 'all' ? undefined : daysAgo(+v), to: undefined } });
