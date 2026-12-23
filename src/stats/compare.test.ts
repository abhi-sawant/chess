import { describe, expect, it } from 'vitest';
import { change, MIN_COMPARED, periodDays, previousPeriod, share } from './compare';

const now = new Date(2026, 11, 23, 12).getTime();

describe('the period before', () => {
  it('has the same length and ends the day before', () => {
    // the last 30 days: from 23 November up to and including today
    const p = previousPeriod({ from: '2026-11-23', timeClass: 'blitz' }, now)!;
    expect(p).toEqual({ from: '2026-10-23', to: '2026-11-22', timeClass: 'blitz' });
    expect(periodDays(p)).toBe(31);
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-31' }, now)).toEqual({
      from: '2026-01-29',
      to: '2026-02-28',
    });
  });

  it('counts a period that runs on past today only up to today', () => {
    expect(previousPeriod({ from: '2026-12-22', to: '2027-06-01' }, now)).toEqual({
      from: '2026-12-20',
      to: '2026-12-21',
    });
  });

  it('does not exist without a start, or for one still to come', () => {
    expect(previousPeriod({}, now)).toBeUndefined();
    expect(previousPeriod({ to: '2026-01-01' }, now)).toBeUndefined();
    expect(previousPeriod({ from: '2027-01-01' }, now)).toBeUndefined();
  });
});

describe('the change', () => {
  const wins = (n: number, won: number) =>
    share(
      Array.from({ length: n }, (_, i) => i),
      (i) => i < won,
    );
  it('needs enough games on both sides', () => {
    expect(change(wins(MIN_COMPARED - 1, 5), wins(100, 50))).toBeUndefined();
    expect(change(wins(100, 50), wins(MIN_COMPARED - 1, 5))).toBeUndefined();
  });

  it('is sure only when luck rarely makes it that large', () => {
    expect(change(wins(40, 22), wins(40, 20))).toEqual({ delta: 5, sure: false });
    expect(change(wins(400, 240), wins(400, 180))).toEqual({ delta: 15, sure: true });
    expect(change(wins(50, 50), wins(50, 50))).toEqual({ delta: 0, sure: false });
  });
});
