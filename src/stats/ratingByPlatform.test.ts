import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { ratingByPlatform } from './index';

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

  it('ignores other time classes and unrated games', () => {
    const out = ratingByPlatform([g('chesscom', '2026-01-01', 1200, 'rapid'), g('lichess', '2026-01-01', 0)], 'blitz');
    expect(out).toEqual([]);
  });
});
