import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { describePosition, parseTyped, sayMove } from './speech';

const START = new Chess().fen();
const after = (...sans: string[]) => {
  const c = new Chess();
  for (const s of sans) c.move(s);
  return c.fen();
};

describe('parseTyped', () => {
  it('takes the usual ways to write a move', () => {
    for (const t of ['Nf3', 'nf3', ' N f3 ', 'Ngf3', 'g1f3', 'g1-f3', 'Nf3!']) {
      expect(parseTyped(START, t), t).toEqual({ uci: 'g1f3' });
    }
    expect(parseTyped(START, 'e4')).toEqual({ uci: 'e2e4' });
    expect(parseTyped(START, 'E4')).toEqual({ uci: 'e2e4' });
  });

  it('reads captures, and never takes a push for one', () => {
    const fen = after('e4', 'd5');
    for (const t of ['exd5', 'ed5', 'e4d5']) expect(parseTyped(fen, t), t).toEqual({ uci: 'e4d5' });
    expect(parseTyped(fen, 'd5')).toEqual({ error: 'd5 is not a legal move here.' });
  });

  it('castles with letters or zeros', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    for (const t of ['O-O', 'o-o', '0-0', '00']) expect(parseTyped(fen, t), t).toEqual({ uci: 'e1g1' });
    expect(parseTyped(fen, '0-0-0')).toEqual({ uci: 'e1c1' });
    expect(parseTyped(START, 'O-O')).toEqual({ error: 'O-O is not a legal move here.' });
  });

  it('prefers the pawn for a small b, then the bishop', () => {
    const both = '4k3/8/8/8/2p5/1P1B4/8/4K3 w - - 0 1';
    expect(parseTyped(both, 'bxc4')).toEqual({ uci: 'b3c4' });
    expect(parseTyped(both, 'Bxc4')).toEqual({ uci: 'd3c4' });
    expect(parseTyped('4k3/8/8/8/2p5/3B4/8/4K3 w - - 0 1', 'bxc4')).toEqual({ uci: 'd3c4' });
  });

  it('asks when a move is not clear', () => {
    const knights = '4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1';
    const unclear = parseTyped(knights, 'Nd2');
    expect('error' in unclear && unclear.error).toMatch(/^More than one piece can go there. Try N[bf]d2 or N[bf]d2\.$/);
    expect(parseTyped(knights, 'Nbd2')).toEqual({ uci: 'b1d2' });
    const promo = '8/4P3/8/8/8/8/k7/4K3 w - - 0 1';
    expect(parseTyped(promo, 'e8')).toEqual({ error: 'Add the piece to promote to, such as e8=Q.' });
    expect(parseTyped(promo, 'e8n')).toEqual({ uci: 'e7e8n' });
    expect(parseTyped(promo, 'e8=Q')).toEqual({ uci: 'e7e8q' });
  });
});

describe('describePosition', () => {
  it('says the last move and whose turn it is', () => {
    expect(describePosition(START)).toBe('White to move.');
    expect(describePosition(after('e4', 'd5', 'exd5'), { from: 'e4', to: 'd5' }, 'exd5')).toBe(
      'White: pawn takes d5. Black to move.',
    );
  });

  it('works from the squares alone', () => {
    expect(describePosition(after('e4', 'e5', 'Nf3'), { from: 'g1', to: 'f3' })).toBe(
      'White: knight from g1 to f3. Black to move.',
    );
    expect(describePosition('r3k2r/8/8/8/8/8/8/2KR3R b kq - 1 1', { from: 'e1', to: 'c1' })).toBe(
      'White: castles queenside. Black to move.',
    );
  });

  it('says how the game ended', () => {
    const mate = after('f3', 'e5', 'g4', 'Qh4#');
    expect(describePosition(mate, { from: 'd8', to: 'h4' })).toBe('Black: queen from d8 to h4, checkmate.');
    expect(describePosition(mate, { from: 'd8', to: 'h4' }, 'Qh4#')).toBe('Black: queen to h4, checkmate.');
    expect(describePosition('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBe('Stalemate.');
  });

  it('spells out SAN', () => {
    expect(sayMove('Nbxd7+')).toBe('knight b takes d7, check');
    expect(sayMove('O-O-O#')).toBe('castles queenside, checkmate');
    expect(sayMove('exd8=Q')).toBe('pawn takes d8, promotes to queen');
  });
});
