import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { COUNTED_REASONS, packWhy, ROLES, unpackWhy, type Why } from '../review/reasonKinds';
import type { ReviewFact, SideFacts } from '../review/reviewFacts';
import { hasPattern, mistakePatterns, patternFilter, punishing, readPattern } from './patterns';
import type { MyReview } from './reviewInsights';

const review = (id: string, playedAt: string, errors: number, why: Why[], more: Partial<SideFacts> = {}): MyReview => {
  const me = { mistakes: errors, misses: 0, blunders: 0, gifts: 0, punished: 0, ...more, why: why.map(packWhy) };
  const opp = { mistakes: 0, misses: 0, blunders: 0, gifts: 2, punished: 1, why: [] };
  return { game: { id, playedAt, myColor: 'black' } as GameFact, me, opp, color: 'b' } as unknown as MyReview;
};

describe('mistake patterns', () => {
  it('store every kind and role of a move', () => {
    for (const kind of COUNTED_REASONS)
      for (const role of ROLES) expect(unpackWhy(packWhy({ ply: 211, kind, role }))).toEqual({ ply: 211, kind, role });
  });

  it('count moves and games per kind, and say how many mistakes have no name', () => {
    const rs = [
      review('a', '2024-01-02', 3, [
        { ply: 10, kind: 'fork', role: 'missed' },
        { ply: 10, kind: 'hanging', role: 'allowed' },
        { ply: 20, kind: 'fork', role: 'missed' },
      ]),
      review('b', '2024-01-01', 2, [{ ply: 30, kind: 'fork', role: 'missed' }]),
    ];
    const p = mistakePatterns(rs);
    expect(p).toMatchObject({ games: 2, errors: 5, unnamed: 2 });
    expect(p.missed).toEqual([{ kind: 'fork', role: 'missed', errors: 3, games: 2, last: { gameId: 'a', ply: 10 } }]);
    expect(p.allowed.map((r) => [r.kind, r.errors])).toEqual([['hanging', 1]]);
    // a fact written before there were reasons
    const old = { ...rs[0], me: { ...rs[0].me, why: undefined } } as unknown as MyReview;
    expect(mistakePatterns([old, rs[1]])).toMatchObject({ games: 1, errors: 2, unnamed: 1 });
  });

  it('tell how often blunders are punished', () => {
    const rs = [review('a', '', 0, [], { gifts: 3, punished: 2 }), review('b', '', 0, [], { gifts: 1, punished: 1 })];
    expect(punishing(rs)).toEqual({
      me: { gifts: 4, punished: 3, pct: 75 },
      opp: { gifts: 4, punished: 2, pct: 50 },
    });
    expect(punishing([]).me.pct).toBeUndefined();
  });

  it('find the same games as a filter', () => {
    const r = review('a', '', 1, [{ ply: 10, kind: 'back-rank', role: 'allowed' }], { gifts: 1, punished: 0 });
    const fact = { m: { lichess: { w: r.opp, b: r.me } } } as unknown as ReviewFact;
    const has = (text: string, f: ReviewFact | undefined = fact) => hasPattern(readPattern(text)!, r.game, f);
    expect(has(patternFilter({ role: 'allowed', kind: 'back-rank' }, 'lichess'))).toBe(true);
    expect(has(patternFilter({ role: 'missed', kind: 'back-rank' }, 'lichess'))).toBe(false);
    expect(has('unpunished.lichess')).toBe(true);
    expect(has('unpunished.custom')).toBe(false);
    expect(hasPattern(readPattern('unpunished.lichess')!, r.game, undefined)).toBe(false);
    for (const bad of ['', 'missed-fork', 'missed-nothing.lichess', 'missed-fork.elo'])
      expect(readPattern(bad)).toBeUndefined();
  });
});
