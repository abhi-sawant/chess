import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import type { MyReview } from './reviewInsights';
import { FINDING_MIN, findings, resultFindings } from './findings';

let n = 0;
/** A rated game on a given local hour and day; results cycle through `results`. */
function game(result: 'win' | 'draw' | 'loss', over: Partial<GameFact> = {}): GameFact {
  n++;
  const at = new Date(2026, 0, 5, 12, 0, 0); // a Monday, noon
  at.setMinutes(at.getMinutes() + n * 600); // ten hours apart: never the same sitting
  return {
    id: `g${n}`,
    platform: 'lichess',
    playedAt: at.toISOString(),
    timeClass: 'blitz',
    termination: result === 'loss' ? 'resignation' : 'checkmate',
    myColor: n % 2 ? 'white' : 'black',
    myResult: result,
    myRating: 1500,
    oppRating: 1500,
    plies: 60,
    opening: { eco: '', name: 'Italian Game', family: 'Italian Game' },
    ...over,
  };
}
const cycle = (k: number, pattern: ('win' | 'draw' | 'loss')[], over: Partial<GameFact> = {}) =>
  Array.from({ length: k }, (_, i) => game(pattern[i % pattern.length], over));

describe('findings', () => {
  it('say nothing about an even record', () => {
    // every win has a loss played at the same time with the same colour: no group stands out
    const gs = cycle(100, ['win']).flatMap((g) => [g, { ...g, id: `${g.id}-l`, myResult: 'loss' as const }]);
    expect(resultFindings(gs)).toEqual([]);
  });

  it('name a big difference by colour, and not a small sample', () => {
    const big = [
      ...cycle(60, ['win', 'win', 'win', 'loss'], { myColor: 'white' }),
      ...cycle(60, ['loss', 'loss', 'loss', 'win'], { myColor: 'black' }),
    ];
    const f = resultFindings(big).find((x) => x.id === 'colour');
    expect(f?.text).toBe('You score 75% with White and 25% with Black: your Black games have the most room to grow.');
    const small = [
      ...cycle(FINDING_MIN - 1, ['win'], { myColor: 'white' }),
      ...cycle(60, ['loss', 'win'], { myColor: 'black' }),
    ];
    expect(resultFindings(small).find((x) => x.id === 'colour')).toBeUndefined();
  });

  it('say nothing about games without a known opening, which have no course', () => {
    const lost = (family: string) => [
      ...cycle(60, ['loss'], { myColor: 'white', opening: { eco: '', name: family, family } }),
      ...cycle(60, ['win'], { myColor: 'white' }),
    ];
    const worst = (gs: GameFact[]) => resultFindings(gs).find((x) => x.id === 'opening-white-worst');
    expect(worst(lost('Scotch Game'))?.action).toMatchObject({ to: '/openings/learn/scotch-game?as=white' });
    expect(worst(lost('Unclassified'))).toBeUndefined();
  });

  it('allow for stronger opponents at some times of the day', () => {
    const hour = (h: number, k: number, pattern: ('win' | 'loss')[], over: Partial<GameFact> = {}) =>
      Array.from({ length: k }, (_, i) =>
        game(pattern[i % pattern.length], {
          playedAt: new Date(2026, 0, 1 + i, h).toISOString(),
          myColor: i % 8 < 4 ? 'white' : 'black',
          ...over,
        }),
      );
    // 25% in the evening against players rated 191 higher, which is what the ratings predict; 50% in the morning
    const evening = hour(20, 120, ['loss', 'loss', 'loss', 'win'], { oppRating: 1691 });
    const morning = hour(8, 120, ['loss', 'win']);
    const of = (gs: GameFact[]) => resultFindings(gs).filter((f) => f.id.startsWith('time-of-day'));
    expect(of([...evening, ...morning])).toEqual([]);
    // the same scores against equal opponents are a finding
    const [f] = of([...evening.map((g) => ({ ...g, oppRating: 1500 })), ...morning]);
    expect(f.tab).toBe('when');
    expect(f.text).toMatch(/what the ratings predict/);
    // without ratings the scores are compared as they are
    const plain = of([...evening, ...morning].map((g) => ({ ...g, oppRating: undefined })));
    expect(plain[0].text).toMatch(/^You score \d+% in the/);
  });

  it('flag losses on time and rank the strongest first', () => {
    const gs = [
      ...cycle(40, ['loss'], { termination: 'timeout', myColor: 'white' }),
      ...cycle(120, ['win', 'win', 'loss'], { myColor: 'black' }),
    ];
    const fs = findings(gs, [], [], 3);
    expect(fs.length).toBeLessThanOrEqual(3);
    expect(fs.map((f) => f.id)).toContain('lost-on-time');
    for (let i = 1; i < fs.length; i++) expect(fs[i - 1].weight).toBeGreaterThanOrEqual(fs[i].weight);
  });

  it('say nothing about winning positions when only losses were reviewed', () => {
    const gs = cycle(80, ['win', 'loss']);
    const side = { acc: 70, phaseAcc: [80, 70, 60], acpl: 50, inacc: 0, mistakes: 0, blunders: 0, misses: 0 };
    const facts = { ...side, errByPhase: [0, 0, 0], movesByPhase: [10, 10, 10] } as unknown as MyReview['me'];
    const review = (g: GameFact) =>
      ({ game: g, me: facts, opp: facts, color: 'w', fact: { gameId: g.id, wWinning: 20 } }) as unknown as MyReview;
    const ids = (rs: MyReview[]) => findings(gs, rs, []).map((f) => f.id);
    // every game was winning at some point, half were won
    expect(ids(gs.map(review))).toContain('conversion');
    expect(ids(gs.filter((g) => g.myResult === 'loss').map(review))).not.toContain('conversion');
  });

  it('name quick moves only when they go wrong clearly more often', () => {
    const gs = cycle(60, ['win', 'loss']);
    const side = { acc: 70, phaseAcc: [null, null, null], errByPhase: [0, 0, 0], movesByPhase: [10, 10, 10] };
    const of = (errs: (i: number) => number[]) =>
      findings(
        gs,
        gs.map((g, i) => {
          const me = { ...side, movesByThink: [10, 10, 5, 5], errByThink: errs(i) };
          return { game: g, me, opp: me, color: 'w', fact: { gameId: g.id } } as unknown as MyReview;
        }),
        [],
      ).find((f) => f.id === 'quick-moves');
    expect(of((i) => [i % 2 ? 2 : 1, i % 2, 0, 0])?.text).toBe(
      'In moves played in under 3 seconds you make 1.5 mistakes per 10, against 0.3 in your slower moves.',
    );
    expect(of((i) => [i % 2, i % 2, i % 4 ? 0 : 1, 0])).toBeUndefined();
    // the slow moves are the hard ones
    expect(of((i) => [0, i % 2, 2, 1])).toBeUndefined();
  });

  it('compare a score with what the ratings predicted', () => {
    const gs = cycle(80, ['loss', 'loss', 'loss', 'win'], { oppRating: 1300 });
    const f = resultFindings(gs).find((x) => x.id === 'strength-down');
    expect(f?.tone).toBe('bad');
    expect(f?.text).toMatch(/^Against lower-rated opponents you score \d+ points below/);
  });
});
