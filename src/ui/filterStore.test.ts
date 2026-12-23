import { describe, expect, it } from 'vitest';
import {
  filterNames,
  isFiltered,
  NO_STATS_FILTER,
  readStatsUrl,
  toFilters,
  writeStatsUrl,
  type StatsFilterState,
} from './filterStore';

const read = (q: string) => readStatsUrl(new URLSearchParams(q));

describe('stats filters in the URL', () => {
  it('reads back what it writes and keeps the other parameters', () => {
    const s: StatsFilterState = {
      timeClass: 'rapid',
      platform: 'lichess',
      color: 'black',
      rated: true,
      range: 'custom',
      from: '2026-01-05',
      to: '2026-03-01',
    };
    const url = writeStatsUrl(new URLSearchParams('tab=time&range=30'), s);
    expect(url.get('tab')).toBe('time');
    expect(readStatsUrl(url)).toEqual(s);
    expect(writeStatsUrl(url, NO_STATS_FILTER).toString()).toBe('tab=time');
  });

  it('ignores values that make no sense', () => {
    expect(isFiltered(read('time=fast&site=x&color=red&rated=no&range=12'))).toBe(false);
    expect(read('range=custom&from=2026-99-99&to=soon')).toMatchObject({ from: undefined, to: undefined });
    // what a date field gives while 2024 is typed
    expect(read('range=custom&from=0002-02-06').from).toBeUndefined();
    expect(read('range=custom&from=2026-02-30').from).toBeUndefined();
    expect(toFilters(read('from=2026-01-01'))).toEqual({});
  });

  it('puts the filters in words', () => {
    expect(filterNames({ timeClass: 'blitz', platform: 'lichess', color: 'white', range: '30' })).toBe(
      'Blitz, Lichess, as White, last 30 days',
    );
    expect(filterNames({ range: 'custom', from: '2026-01-05' })).toMatch(/^from .*2026/);
    expect(filterNames(NO_STATS_FILTER)).toBe('');
  });

  it('counts a relative range back from today', () => {
    const now = new Date(2026, 11, 23, 12).getTime();
    expect(toFilters({ range: '30' }, now).from).toBe('2026-11-23');
    expect(toFilters({ range: 'custom', to: '2026-02-01' }, now)).toMatchObject({ from: undefined, to: '2026-02-01' });
  });
});
