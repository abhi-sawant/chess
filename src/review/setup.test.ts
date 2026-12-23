import { DEFAULT_POSITION } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { checkSetup, emptySetup, setupFromFen, setupToFen, withPieces } from './setup';
import { addLine, fromMoves, ROOT } from './tree';

const check = (fen: string) => checkSetup(setupFromFen(fen)!);

describe('setup FEN', () => {
  it('round-trips, and reads a FEN with only the pieces', () => {
    for (const fen of [DEFAULT_POSITION, '8/5k2/8/3pP3/8/8/4K3/8 w - d6 0 42'])
      expect(setupToFen(setupFromFen(fen)!)).toBe(fen);
    expect(setupToFen(setupFromFen('4k3/8/8/8/8/8/8/4K3')!)).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  });

  it('rejects text that is not a FEN', () => {
    for (const bad of ['', 'hello', '8/8/8/8/8/8/8', '9/8/8/8/8/8/8/8', 'kkkkkkkkk/8/8/8/8/8/8/8', '8/8/8/8/8/8/8/8 x'])
      expect(setupFromFen(bad)).toBeNull();
  });

  it('reads a FEN pasted with its quotes', () => {
    const fen = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';
    for (const s of [`"${fen}"`, ` “${fen}” `, `'${fen}'`]) expect(setupToFen(setupFromFen(s)!)).toBe(fen);
  });

  it('drops castling rights and en passant that no longer fit', () => {
    const start = setupFromFen(DEFAULT_POSITION)!;
    const { h1: _, ...rest } = start.pieces;
    expect(setupToFen(withPieces(start, rest)).split(' ')[2]).toBe('Qkq');
    expect(setupToFen(setupFromFen('4k3/8/8/8/8/8/8/4K3 w - d6 0 1')!).split(' ')[3]).toBe('-');
  });
});

describe('checkSetup', () => {
  it('accepts playable positions', () => {
    expect(check(DEFAULT_POSITION).fen).toBe(DEFAULT_POSITION);
    expect(check('4k3/8/8/8/8/8/8/4K2R b K - 0 1').error).toBeUndefined();
    expect(check('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1').error).toBeUndefined(); // the side to move may be in check
  });

  it('explains what is wrong', () => {
    expect(checkSetup(emptySetup()).error).toMatch(/one king/);
    expect(check('4k3/8/8/8/8/8/8/P3K3').error).toMatch(/Pawns/);
    expect(check('4k3/pppppppp/p7/8/8/8/8/4K3').error).toMatch(/Black has more than 8 pawns/);
    expect(check('4k3/8/8/8/8/QQQQQQQQ/QQQQQQQQ/4K3').error).toMatch(/White has more than 16/);
    expect(check('8/8/8/3kK3/8/8/8/8').error).toMatch(/next to each other/);
    expect(check('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1').error).toMatch(/Black is in check/);
  });
});

it('a tree from a position with black to move numbers its moves from there', () => {
  const r = addLine(fromMoves([], '4k3/8/8/8/8/8/8/4K2R b K - 0 10'), ROOT, ['e8e7', 'e1g1']);
  expect(r.ids.map((id) => r.tree.nodes[id].ply)).toEqual([20, 21]);
  expect(r.tree.nodes[r.ids[1]].san).toBe('O-O');
});
