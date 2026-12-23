import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { currentRatings, ratingByPlatform, smoothRatings } from './index';
import { preGameRatings } from './insights';

const g = (platform: GameFact['platform'], day: string, rating: number, timeClass: GameFact['timeClass'] = 'blitz') =>
  ({
    id: `${platform}${day}`,
    platform,
    playedAt: `${day}T10:00:00Z`,
    timeClass,
    termination: 'resignation',
    myResult: 'win',
    myRating: rating,
    opening: { eco: '', name: '', family: '' },
  }) as GameFact;

describe('ratingByPlatform', () => {
  it('keeps each site on its own series and never merges ratings', () => {
    const out = ratingByPlatform(
      [
        g('chesscom', '2026-01-01', 1200),
        g('lichess', '2026-01-01', 1800),
        g('chesscom', '2026-01-02', 1215),
        g('lichess', '2026-01-03', 1790),
        g('lichess', '2026-01-03', 1805),
      ],
      'blitz',
    );
    expect(out.map((p) => p.platform)).toEqual(['lichess', 'chesscom']);
    expect(out[0].series.map((p) => p.rating)).toEqual([1800, 1805]);
    expect(out[0].games).toBe(3);
    expect(out[1].series.map((p) => p.rating)).toEqual([1200, 1215]);
  });

  it('takes the peak from every game and the change from before the first one', () => {
    const day = [1190, 1230, 1120].map((r, i) => ({ ...g('chesscom', '2026-01-02', r), id: `d${i}` }));
    const all = [g('chesscom', '2026-01-01', 1200), ...day];
    const [p] = ratingByPlatform(day, 'blitz', preGameRatings(all));
    expect(p.series).toHaveLength(1);
    expect(p.summary).toEqual({ now: 1120, start: 1200, change: -80, peak: 1230, belowPeak: -110 });
    // nothing before it: the first game's own rating is the start
    expect(ratingByPlatform(day, 'blitz', preGameRatings(day))[0].summary.start).toBe(1190);
  });

  it('keeps the pool peak when only one colour is shown', () => {
    const all = [1200, 1260, 1210].map((r, i) => ({
      ...g('chesscom', `2026-01-0${i + 1}`, r),
      myColor: i === 1 ? ('black' as const) : ('white' as const),
    }));
    const white = all.filter((x) => x.myColor === 'white');
    const [p] = ratingByPlatform(white, 'blitz', preGameRatings(all), all);
    expect(p.games).toBe(2);
    expect(p.summary).toMatchObject({ now: 1210, peak: 1260, belowPeak: -50 });
    // another site's games are another pool
    const lichess = g('lichess', '2026-01-02', 1900);
    expect(ratingByPlatform(white, 'blitz', [], [...all, lichess])[0].summary.peak).toBe(1260);
  });

  it('uses the rating after each game, also where the site gives the one before', () => {
    const games = [
      { ...g('lichess', '2026-01-01', 1500), ratingAfter: 1508 },
      { ...g('lichess', '2026-01-02', 1508), ratingAfter: 1501 },
    ];
    const [p] = ratingByPlatform(games, 'blitz', preGameRatings(games));
    expect(p.series.map((x) => x.rating)).toEqual([1508, 1501]);
    expect(p.summary).toEqual({ now: 1501, start: 1500, change: 1, peak: 1508, belowPeak: -7 });
  });

  it('keeps two accounts on one site apart', () => {
    const by = (account: string, day: number, rating: number) => ({
      ...g('chesscom', `2026-01-0${day}`, rating),
      id: `${account}${day}`,
      account,
    });
    const games = [
      by('Main', 1, 1500),
      by('Alt', 2, 1100),
      by('main', 3, 1510),
      by('Main', 4, 1504),
      by('Alt', 5, 1090),
    ];
    const out = ratingByPlatform(games, 'blitz', preGameRatings(games));
    expect(out.map((p) => [p.account, p.series.map((x) => x.rating), p.summary.peak])).toEqual([
      ['Main', [1500, 1510, 1504], 1510],
      ['Alt', [1100, 1090], 1100],
    ]);
    // one account needs no name
    expect(ratingByPlatform([games[0]], 'blitz')[0].account).toBeUndefined();
  });

  it('leaves casual games out', () => {
    const casual = { ...g('lichess', '2026-01-02', 1900), rated: false };
    const [p] = ratingByPlatform([g('lichess', '2026-01-01', 1500), casual], 'blitz');
    expect(p.summary).toMatchObject({ now: 1500, peak: 1500 });
    expect(p.games).toBe(1);
  });

  it('gives the newest rating of the pool played most in each time control', () => {
    const games = [
      g('chesscom', '2026-01-01', 1200),
      { ...g('lichess', '2026-01-02', 1500), ratingAfter: 1507 },
      g('chesscom', '2026-01-03', 1210),
      g('chesscom', '2026-01-04', 1300, 'rapid'),
      g('other', '2026-01-05', 0, 'classical'),
    ];
    expect(currentRatings(games)).toEqual([
      { timeClass: 'blitz', rating: 1210, platform: 'chesscom', account: undefined },
      { timeClass: 'rapid', rating: 1300, platform: 'chesscom', account: undefined },
    ]);
  });

  it('ignores other time classes and unrated games', () => {
    const out = ratingByPlatform([g('chesscom', '2026-01-01', 1200, 'rapid'), g('lichess', '2026-01-01', 0)], 'blitz');
    expect(out).toEqual([]);
  });
});

describe('smoothRatings', () => {
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
  const line = (n: number, f: (i: number) => number) =>
    Array.from({ length: n }, (_, i) => ({ date: day(i), rating: f(i) }));
  const swing = (rs: { rating: number }[]) => rs.slice(1).reduce((a, r, i) => a + Math.abs(r.rating - rs[i].rating), 0);

  it('keeps the days and evens out the ups and downs', () => {
    const raw = line(60, (i) => 1500 + (i % 2 ? 40 : -40));
    const smooth = smoothRatings(raw)!;
    expect(smooth.map((r) => r.date)).toEqual(raw.map((r) => r.date));
    expect(swing(smooth)).toBeLessThan(swing(raw) / 20);
    for (const r of smooth.slice(5, -5)) expect(Math.abs(r.rating - 1500)).toBeLessThan(5);
  });
  it('follows a steady climb and a flat line', () => {
    expect(smoothRatings(line(40, () => 1500))!.every((r) => r.rating === 1500)).toBe(true);
    expect(smoothRatings(line(40, (i) => 1500 + i * 10))![20].rating).toBe(1700);
  });
  it('does not mix ratings across a long break', () => {
    const raw = [...line(10, () => 1200), ...line(10, () => 1600).map((r, i) => ({ ...r, date: day(1000 + i) }))];
    const smooth = smoothRatings(raw)!;
    expect(smooth[9].rating).toBe(1200);
    expect(smooth[10].rating).toBe(1600);
  });
  it('leaves a short line alone', () => {
    expect(smoothRatings(line(11, (i) => 1500 + i))).toBeUndefined();
  });
});
