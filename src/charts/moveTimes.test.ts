import { describe, expect, it } from 'vitest';
import { thinkTotals, timeMark } from './moveTimes';

describe('move times', () => {
  it('adds up each side on its own', () => {
    const spent = [2, 10, 4, undefined, 12, 20];
    expect(thinkTotals(spent, 'w')).toEqual({ average: 6, longest: 12, ply: 5 });
    expect(thinkTotals(spent, 'b')).toEqual({ average: 15, longest: 20, ply: 6 });
    expect(thinkTotals([undefined], 'w')).toBeUndefined();
  });

  it('marks a round time inside the bars', () => {
    expect(timeMark(100)).toBe(60);
    expect(timeMark(8)).toBe(5);
    expect(timeMark(1)).toBeUndefined();
  });
});
