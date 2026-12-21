import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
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

  it('compare a score with what the ratings predicted', () => {
    const gs = cycle(80, ['loss', 'loss', 'loss', 'win'], { oppRating: 1300 });
    const f = resultFindings(gs).find((x) => x.id === 'strength-down');
    expect(f?.tone).toBe('bad');
    expect(f?.text).toMatch(/^Against lower-rated opponents you score \d+ points below/);
  });
});
