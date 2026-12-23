import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { ratingByPlatform } from './index';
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

  it('ignores other time classes and unrated games', () => {
    const out = ratingByPlatform([g('chesscom', '2026-01-01', 1200, 'rapid'), g('lichess', '2026-01-01', 0)], 'blitz');
    expect(out).toEqual([]);
  });
});
