import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { dayLabel } from '../import/dates';
import { dayStart, localDay } from './dates';
import { applyFilters, monthly, ratingDaily, summary } from './index';
import { byTimeOfDay, byWeekday, sessions, weekHourGrid } from './insights';

const game = (playedAt: string) =>
  ({ id: playedAt, playedAt, myResult: 'win', timeClass: 'blitz', platform: 'other', myRating: 1500 }) as GameFact;

describe.each([
  ['Asia/Kolkata', '2025-01-01', '2024-12-31'],
  ['America/New_York', '2024-12-31', '2024-12-30'],
])('days in %s', (zone, evening, night) => {
  const before = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = zone;
  });
  afterAll(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
  // 01:30 on 1 January in India, 15:00 on 31 December in New York; the second is 06:30 and 20:00 a day earlier
  const games = [game('2024-12-31T01:00:00Z'), game('2024-12-31T20:00:00Z')];

  it('reads the day of a game in local time', () => {
    expect(games.map((g) => localDay(g.playedAt))).toEqual([night, evening]);
    expect(ratingDaily(games, 'blitz').map((p) => p.date)).toEqual([night, evening]);
    expect(monthly(games).at(-1)!.month).toBe(evening.slice(0, 7));
  });

  it('filters by local days, both ends included', () => {
    expect(applyFilters(games, { from: evening })).toEqual([games[1]]);
    expect(applyFilters(games, { to: night })).toEqual([games[0]]);
    expect(applyFilters(games, { from: night, to: evening })).toHaveLength(2);
    expect(localDay(dayStart(evening))).toBe(evening);
  });

  it('keeps the day of a game whose file gives no time, and no hour for it', () => {
    const g = game('2023-05-01T00:00:00Z'); // a Monday
    expect(dayLabel(g)).toMatch(/\b1\b/);
    expect(ratingDaily([g], 'blitz')[0].date).toBe('2023-05-01');
    expect(monthly([g]).map((m) => m.month)).toEqual(['2023-05']);
    expect(applyFilters([g], { from: '2023-05-01', to: '2023-05-01' })).toHaveLength(1);
    expect(applyFilters([g], { to: '2023-04-30' })).toHaveLength(0);
    expect(applyFilters([g], { from: '2023-05-02' })).toHaveLength(0);
    expect(byWeekday([g]).find((r) => r.games)?.label).toMatch(/^Mon/);
    expect(byTimeOfDay([g]).some((r) => r.games)).toBe(false);
    expect(
      weekHourGrid([g])
        .flat()
        .some((c) => c.games),
    ).toBe(false);
    expect(sessions([g, { ...g, id: 'b' }])).toHaveLength(0);
  });
});

it('keeps undated games out of the stats by date', () => {
  const none = { ...game('1970-01-01T00:00:00Z'), partialDate: 'none' as const };
  const games = [none, { ...game('2023-01-01T00:00:00Z'), partialDate: 'year' as const }, game('2026-05-10T12:00:00Z')];
  expect(monthly(games).map((m) => m.month)).toEqual(['2026-05']);
  expect(ratingDaily(games, 'blitz')).toHaveLength(1);
  expect(summary(games)).toMatchObject({ games: 3, first: { playedAt: '2023-01-01T00:00:00Z', partialDate: 'year' } });
  expect(applyFilters(games, { to: '2026-12-31' })).toHaveLength(2);
  expect(applyFilters(games, {})).toHaveLength(3);
});
