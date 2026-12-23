import { describe, expect, it } from 'vitest';
import {
  effectiveFilter,
  filterCount,
  gamesHref,
  NO_FILTER,
  readGamesUrl,
  statsGames,
  writeGamesUrl,
} from './gamesFilter';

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
      color: 'black',
      from: '2024-05-01',
      to: '2024-05-31',
      ending: 'timeout',
      opening: "Queen's Gambit Declined",
      variation: "Queen's Gambit Declined: Exchange Variation",
      trouble: 'onlyMe',
      shape: 'endRook',
      pattern: 'missed-fork.lichess',
      position: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -',
      rated: 'no',
      mine: 'yes',
      star: 'yes',
      notes: 'yes',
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

  it('ignores days that are not real or only half typed', () => {
    expect(read('from=2024-02-30&to=0002-01-01').filter).toEqual(NO_FILTER);
  });

  it('makes links for numbers, with the filters of the statistics', () => {
    expect(gamesHref({})).toBe('/games');
    expect(gamesHref({ ...statsGames(), result: 'loss', ending: 'timeout' })).toBe(
      '/games?result=loss&ending=timeout&mine=yes',
    );
    const href = gamesHref({ ...statsGames({ timeClass: 'blitz', rated: true, from: '2024-05-01' }), color: 'white' });
    expect(read(href.split('?')[1]).filter).toEqual({
      ...NO_FILTER,
      mine: 'yes',
      timeClass: 'blitz',
      rated: 'yes',
      from: '2024-05-01',
      color: 'white',
    });
  });

  it('ignores the filters that To review hides', () => {
    const f = { ...NO_FILTER, review: 'todo', platform: 'lichess', search: 'x', result: 'win' } as const;
    expect(effectiveFilter(f)).toEqual({ ...NO_FILTER, review: 'todo' });
    expect(effectiveFilter({ ...f, review: 'reviewed' }).platform).toBe('lichess');
  });
});
