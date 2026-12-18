import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { bestOffer, offerOf } from './offer';

describe('offerOf', () => {
  it('finds a piece left for the taking, net of what the move captured', () => {
    // Nxe5 takes a pawn, and d6xe5 wins the knight back
    const o = offerOf('rnbqkbnr/ppp2ppp/3p4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3', 'f3e5');
    expect(o).toMatchObject({ gain: 3, captured: 1, moved: true, inCheck: false });
  });

  it('sees that a defended piece is not for free', () => {
    // Nd5 is attacked by the f6 knight and defended by the e4 pawn: Nxd5 exd5 is an even trade
    expect(offerOf('r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4', 'c3d5').gain).toBe(0);
    // a knight for a pawn is still a gain for the side taking: Nb5 axb5 Bxb5
    expect(offerOf('rnbqkbnr/1ppp1ppp/p7/4p3/2B1P3/2N5/PPPP1PPP/R1BQK1NR w KQkq - 0 4', 'c3b5').gain).toBe(2);
  });

  it('counts what was already hanging before the move', () => {
    // the c3 knight is attacked by the b4 pawn (and defended) before and after a quiet move: bxc3 dxc3 wins 3 - 1
    const o = offerOf('rnbqkbnr/p1pppppp/8/8/1p2P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3', 'g1f3');
    expect(o.gain).toBe(2);
    expect(o.gainBefore).toBe(2);
    expect(o.moved).toBe(false);
  });

  it('counts the promotion when a pawn takes onto the last rank', () => {
    // bxa1=Q wins the rook and promotes; Qxa1 takes the new queen back: 5 + 8 - 9
    expect(bestOffer(new Chess('4k3/8/8/8/8/8/1p6/R2QK3 b - - 0 1'))).toEqual({ gain: 4, square: 'a1' });
    expect(bestOffer(new Chess('4k3/8/8/8/8/8/1p6/R3K3 b - - 0 1')).gain).toBe(13);
  });

  it('reports check, and no offer for an illegal move', () => {
    expect(offerOf('4k3/8/8/8/8/8/4r3/4K3 w - - 0 1', 'e1d1').inCheck).toBe(true);
    expect(offerOf('4k3/8/8/8/8/8/8/4K3 w - - 0 1', 'e1e3')).toMatchObject({ gain: 0, captured: 0 });
  });
});
