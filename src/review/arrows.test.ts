import { describe, expect, it } from 'vitest';
import type { PvLine } from '../engine/parse';
import { ARROW, bestMoveColor, engineArrows } from './arrows';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BLACK = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
// white king on a1 in check from the queen on b2, which is unprotected: Kxb2 is the only legal move
const FORCED = '7k/8/8/8/8/8/1q6/K7 w - - 0 1';

const line = (multipv: number, uci: string, cp: number, depth = 14): PvLine => ({ multipv, depth, cp, pv: [uci] });

describe('engine arrows', () => {
  it('draws the best move green and close alternatives grey, thinner when worse', () => {
    const a = engineArrows(START, [line(1, 'e2e4', 30), line(2, 'd2d4', 25), line(3, 'a2a3', -40)]);
    expect(a.map((x) => [x.from + x.to, x.color])).toEqual([
      ['a2a3', ARROW.alternative],
      ['d2d4', ARROW.alternative],
      ['e2e4', ARROW.best],
    ]);
    expect(a[0].width!).toBeLessThan(a[1].width!);
  });

  it('draws the only good move blue, without the moves that lose ground', () => {
    const a = engineArrows(START, [line(1, 'e2e4', 50), line(2, 'd2d4', -200)]);
    expect(a).toMatchObject([{ from: 'e2', to: 'e4', color: ARROW.only }]);
  });

  it('reads scores from the side to move', () => {
    expect(bestMoveColor(BLACK, [line(1, 'e7e5', -50), line(2, 'a7a6', 200)])).toBe(ARROW.only);
    expect(bestMoveColor(BLACK, [line(1, 'e7e5', 30), line(2, 'c7c5', 35)])).toBe(ARROW.best);
  });

  it('stays green when the side to move is winning anyway', () => {
    expect(bestMoveColor(START, [line(1, 'e2e4', 900), line(2, 'd2d4', 300)])).toBe(ARROW.best);
  });

  it('counts the only legal move as an only move, but not a single engine line', () => {
    expect(bestMoveColor(FORCED, [line(1, 'a1b2', 0)])).toBe(ARROW.only);
    expect(bestMoveColor(START, [line(1, 'e2e4', 30)])).toBe(ARROW.best);
  });

  it('judges the colour from all lines but draws at most `max`', () => {
    const close = [line(1, 'e2e4', 30), line(2, 'd2d4', 25)];
    expect(engineArrows(START, close, { max: 1 })).toHaveLength(1);
    const gap = [line(1, 'e2e4', 50), line(2, 'd2d4', -200)];
    expect(engineArrows(START, gap, { max: 1 })[0].color).toBe(ARROW.only);
  });

  it('ignores a move repeated at two ranks', () => {
    expect(engineArrows(START, [line(1, 'e2e4', 50), line(2, 'e2e4', -200)])).toMatchObject([{ color: ARROW.best }]);
  });

  it('draws threats red', () => {
    const a = engineArrows(START, [line(1, 'e2e4', 50), line(2, 'd2d4', 40)], { threat: true });
    expect(a.map((x) => x.color)).toEqual([ARROW.threat, ARROW.threat]);
  });

  it('draws nothing without a deep enough line', () => {
    expect(engineArrows(START, [])).toEqual([]);
    expect(engineArrows(START, [line(1, 'e2e4', 30, 3)])).toEqual([]);
  });
});
