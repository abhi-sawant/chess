import { describe, expect, it } from 'vitest';
import { material } from './captured';

describe('captured pieces', () => {
  it('counts what each side has taken and who is ahead', () => {
    const m = material('r1bqkbnr/pp1ppppp/8/8/8/8/PPP2PPP/RNBQKB1R w KQkq - 0 1');
    expect(m.captured('w')).toEqual([
      ['n', 1],
      ['p', 1],
    ]);
    expect(m.captured('b')).toEqual([
      ['n', 1],
      ['p', 2],
    ]);
    expect(m.diff).toBe(-1);
  });

  it('does not count a promoted pawn as taken', () => {
    // White has a second queen and seven pawns: nothing of White's was captured
    const m = material('4k3/8/8/8/8/8/PPPPPPP1/RNBQKBNQ w - - 0 1');
    expect(m.captured('b')).toEqual([['r', 1]]);
    expect(material('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBQR w - - 0 1').captured('b')).toEqual([['n', 1]]);
  });

  it('compares with the position the board started from', () => {
    const from = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    expect(material(from, from).captured('w')).toEqual([]);
  });
});
