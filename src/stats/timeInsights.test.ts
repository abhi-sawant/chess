import { describe, expect, it } from 'vitest';
import type { ClockFact, SideClock } from '../db/clockFacts';
import type { GameFact } from '../db/gameFacts';
import type { ReviewFact, SideFacts } from '../review/reviewFacts';
import type { MyReview } from './reviewInsights';
import {
  clockLeadScores,
  clockUse,
  joinClocks,
  lostOnTimeBetter,
  pressureErrors,
  timeSummary,
  troubleScores,
} from './timeInsights';

let n = 0;
const side = (over: Partial<SideClock> = {}): SideClock => ({ end: 30, min: 30, left: [50, 40, null, null], ...over });
function g(me: Partial<SideClock>, opp: Partial<SideClock>, over: Partial<GameFact> = {}): GameFact {
  n++;
  const clk: ClockFact = { base: 60, inc: 0, w: side(me), b: side(opp) };
  return {
    id: `g${n}`,
    platform: 'lichess',
    playedAt: `2026-01-01T00:${String(n).padStart(2, '0')}:00Z`,
    timeClass: 'bullet',
    termination: 'resignation',
    myColor: 'white',
    myResult: 'win',
    opening: { eco: '', name: '', family: '' },
    clk,
    ...over,
  };
}

describe('time insights', () => {
  it('reads your side and skips games without clocks', () => {
    const cs = joinClocks([
      g({ end: 5 }, { end: 40 }),
      g({}, {}, { myColor: 'black' }),
      { ...g({}, {}), clk: undefined },
    ]);
    expect(cs.map((c) => [c.me.end, c.opp.end])).toEqual([
      [5, 40],
      [30, 30],
    ]);
  });

  it('scores by who got into time trouble and counts losses on time', () => {
    const cs = joinClocks([
      g({ low: 30 }, {}, { myResult: 'loss', termination: 'timeout' }),
      g({}, { low: 40 }),
      g({ low: 30 }, { low: 41 }, { myResult: 'draw' }),
      g({}, {}, { myResult: 'loss' }),
    ]);
    const rows = Object.fromEntries(troubleScores(cs).map((r) => [r.key, r.games]));
    expect(rows).toEqual({ none: 1, opp: 1, me: 1, both: 1 });
    const s = timeSummary(cs);
    expect([s.trouble, s.oppTrouble, s.lostOnTime, s.lostOnTimePct]).toEqual([50, 50, 1, 50]);
  });

  it('compares clocks at move 20 and averages the clock left', () => {
    const cs = joinClocks([
      g({ left: [50, 40, null, null] }, { left: [50, 20, null, null] }),
      g({ left: [50, 20, null, null] }, { left: [50, 40, null, null] }, { myResult: 'loss' }),
      g({ left: [50, 30, null, null] }, { left: [50, 31, null, null] }),
    ]);
    const short = joinClocks([g({ left: [50, null, null, null] }, { left: [50, null, null, null] })]);
    const lead = clockLeadScores([...cs, ...short]);
    // against your average in the games that got to move 20, not in all of them
    expect([lead.games, lead.pct]).toEqual([3, 66.7]);
    expect(lead.rows.map((r) => [r.key, r.games, r.pct, r.expPct, r.diff])).toEqual([
      ['ahead', 1, 100, 66.7, 33.3],
      ['even', 1, 100, 66.7, 33.3],
      ['behind', 1, 0, 66.7, -66.7],
    ]);
    const use = clockUse(cs);
    expect(use.map((u) => u.move)).toEqual([10, 20]);
    expect(use[1].me).toBe(50);
  });

  it('rates errors in time trouble and finds time losses in better positions', () => {
    const me = (over: Partial<SideFacts>): SideFacts => ({
      acc: 80,
      phaseAcc: [null, null, null],
      acpl: 0,
      inacc: 0,
      mistakes: 0,
      blunders: 0,
      misses: 0,
      errByPhase: [1, 2, 1],
      movesByPhase: [10, 10, 10],
      ...over,
    });
    const r = (over: Partial<SideFacts>, fact: Partial<ReviewFact> = {}, game: Partial<GameFact> = {}): MyReview => ({
      game: g({}, {}, game),
      color: 'w',
      me: me(over),
      opp: me({}),
      fact: { gameId: 'x', createdAt: 'x', v: 2, ...fact },
    });
    const p = pressureErrors([r({ movesLow: 5, errLow: 2 }), r({ movesLow: 5, errLow: 0 }), r({})]);
    expect(p).toMatchObject({ games: 2, movesLow: 10, lowPer10: 2, normalPer10: 1.2, lowShare: 25 });
    const lost = lostOnTimeBetter([
      r({}, { endWin: 90 }, { myResult: 'loss', termination: 'timeout' }),
      r({}, { endWin: 20 }, { myResult: 'loss', termination: 'timeout' }),
      r({}, { endWin: 90 }, { myResult: 'loss' }),
    ]);
    expect(lost.map((x) => x.endWin)).toEqual([90]);
  });
});
