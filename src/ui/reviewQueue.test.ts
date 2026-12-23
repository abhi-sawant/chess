import { describe, expect, it } from 'vitest';
import { reviewQueue, worthReview } from './reviewQueue';

describe('the review queue', () => {
  it('skips losses with almost no moves, but not a quick mate', () => {
    expect(worthReview({ plies: 3, termination: 'resignation' })).toBe(false);
    expect(worthReview({ plies: 8, termination: 'checkmate' })).toBe(true);
    expect(worthReview({ plies: 10, termination: 'timeout' })).toBe(true);
    expect(worthReview({})).toBe(true);
    const loss = (id: string, plies: number) => ({
      id,
      plies,
      myResult: 'loss' as const,
      termination: 'abandoned' as const,
      playedAt: '2026-05-01T10:00:00Z',
    });
    expect(reviewQueue([loss('a', 1), loss('b', 40)]).map((g) => g.id)).toEqual(['b']);
  });
});
