import { describe, expect, it } from 'vitest';
import { effectiveFilter, filterCount, NO_FILTER, readGamesUrl, writeGamesUrl } from './gamesFilter';

const read = (s: string) => readGamesUrl(new URLSearchParams(s));
const write = (s: string, change: Parameters<typeof writeGamesUrl>[1]) =>
  writeGamesUrl(new URLSearchParams(s), change).toString();

describe('Games page URL', () => {
  it('reads nothing as no filter, and ignores values it does not know', () => {
    expect(read('')).toEqual({ filter: NO_FILTER, page: 1 });
    expect(read('time=weekly&result=&site=fide&page=-3')).toEqual({ filter: NO_FILTER, page: 1 });
  });

  it('round-trips every filter and the page', () => {
    const filter = {
      search: 'caro kann & co',
      review: 'reviewed',
      timeClass: 'blitz',
      result: 'loss',
      platform: 'lichess',
      opponent: 'Some_One',
    } as const;
    const url = write('', { ...filter, page: 3 });
    expect(read(url)).toEqual({ filter, page: 3 });
    expect(filterCount(filter)).toBe(4);
  });

  it('keeps the search when the status changes, and starts at page 1', () => {
    expect(read(write('q=italian&page=4', { review: 'unreviewed' }))).toEqual({
      filter: { ...NO_FILTER, search: 'italian', review: 'unreviewed' },
      page: 1,
    });
  });

  it('keeps the filters when only the page changes, and leaves defaults out', () => {
    expect(write('time=blitz&page=2', { page: 3 })).toBe('time=blitz&page=3');
    expect(write('time=blitz&page=2', { page: 1 })).toBe('time=blitz');
    expect(write('time=blitz', { timeClass: 'all' })).toBe('');
  });

  it('ignores the filters that To review hides', () => {
    const f = { ...NO_FILTER, review: 'todo', platform: 'lichess', search: 'x', result: 'win' } as const;
    expect(effectiveFilter(f)).toEqual({ ...NO_FILTER, review: 'todo' });
    expect(effectiveFilter({ ...f, review: 'reviewed' }).platform).toBe('lichess');
  });
});
