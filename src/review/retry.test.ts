import { describe, expect, it } from 'vitest';
import { nextResult, retryTally } from './retry';
import type { MoveReview } from './types';
import { askTwice, atLeastAsDeep } from './useLiveEngine';

describe('retry results', () => {
  it('counts a mistake found after a wrong try as solved', () => {
    expect(nextResult(undefined, 'right')).toBe('solved');
    expect(nextResult(nextResult(undefined, 'wrong'), 'right')).toBe('solved');
    expect(nextResult('skipped', 'right')).toBe('solved');
  });

  it('keeps a shown solution apart, whatever comes after it', () => {
    const shown = nextResult('failed', 'shown');
    expect(shown).toBe('helped');
    expect(nextResult(shown, 'right')).toBe('helped');
    expect(nextResult('solved', 'shown')).toBe('solved');
  });

  it('marks only what had no result as skipped', () => {
    expect(nextResult(undefined, 'passed')).toBe('skipped');
    expect(nextResult('failed', 'passed')).toBe('failed');
    expect(nextResult('solved', 'passed')).toBe('solved');
  });

  it('adds up a round, with the ones to try again', () => {
    const list = [2, 4, 6, 8, 10].map((ply) => ({ ply }) as MoveReview);
    const t = retryTally(list, { 2: 'solved', 4: 'helped', 6: 'failed', 8: 'skipped' });
    expect(t).toMatchObject({ solved: 1, helped: 1, skipped: 3 });
    expect(t.missed.map((m) => m.ply)).toEqual([4, 6, 8, 10]);
  });
});

describe('asking an engine that breaks', () => {
  /** engines answer with their number, or break; a broken one is held until the drop is through */
  const engines = (broken: number[]) => {
    let made = 0;
    let held: number | undefined;
    return {
      open: async () => (held ??= ++made),
      ask: async (n: number) => {
        if (broken.includes(n)) throw new Error(`engine ${n} broke`);
        return n;
      },
      drop: async () => {
        await Promise.resolve();
        held = undefined;
        return true;
      },
      made: () => made,
    };
  };
  it('asks a new one, once', async () => {
    const one = engines([1]);
    expect(await askTwice(one.open, one.ask, one.drop)).toBe(2);
    const both = engines([1, 2]);
    await expect(askTwice(both.open, both.ask, both.drop)).rejects.toThrow('engine 2 broke');
    expect(await askTwice(both.open, both.ask, both.drop)).toBe(3);
  });
  it('starts none after the page was left', async () => {
    const e = engines([1]);
    await expect(askTwice(e.open, e.ask, async () => false)).rejects.toThrow('engine 1 broke');
    expect(e.made()).toBe(1);
  });
});

describe('live lines kept from an earlier search', () => {
  const lines = (depth: number, n = 1) =>
    Array.from({ length: n }, (_, i) => ({ multipv: i + 1, depth, cp: 0, pv: ['e2e4'] }));
  it('are replaced only by a search that got as far', () => {
    expect(atLeastAsDeep(lines(1), undefined)).toBe(true);
    expect(atLeastAsDeep(lines(5, 2), lines(20, 2))).toBe(false);
    expect(atLeastAsDeep(lines(20, 1), lines(20, 2))).toBe(false);
    expect(atLeastAsDeep(lines(20, 2), lines(20, 2))).toBe(true);
    expect(atLeastAsDeep(lines(21, 1), lines(20, 2))).toBe(true);
  });
});
