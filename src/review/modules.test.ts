import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { analyzeGame, gameFens } from './analyzeGame';
import { buildReview } from './buildReview';
import { formatClock, parseClocks, parseTimeControl } from './clocks';
import { describeLoss, explainMove, explainReasons, forkTargets, lineMaterial, materialSwing } from './explain';
import { formatLine, nullMoveFen, pvToSan } from './lines';
import { exportPgn } from './pgnExport';
import { detectPhases, phaseOf } from './phases';
import { estimateRating } from './rating';
import { judgeAttempt, judgeByWin, retryList } from './retry';
import {
  addLine,
  addMove,
  fromMoves,
  lineEnd,
  lineInTree,
  mainlinePly,
  pathTo,
  promote,
  removeNode,
  ROOT,
  sameGame,
  setComment,
} from './tree';
import type { Analyser } from '../engine/uci';
import type { MoveReview } from './types';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('lines', () => {
  it('converts a PV to numbered SAN', () => {
    const l = pvToSan(START, ['e2e4', 'e7e5', 'g1f3']);
    expect(l.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3']);
    expect(formatLine(l)).toBe('1. e4 e5 2. Nf3');
  });
  it('numbers a line that starts with black', () => {
    const fen = pvToSan(START, ['e2e4'])[0].fen;
    expect(formatLine(pvToSan(fen, ['e7e5', 'g1f3']))).toBe('1... e5 2. Nf3');
  });
  it('stops at an illegal move', () => {
    expect(pvToSan(START, ['e2e4', 'e2e4'])).toHaveLength(1);
  });
  it('null move flips the side to move', () => {
    expect(nullMoveFen(START)?.split(' ')[1]).toBe('b');
  });
});

describe('tree', () => {
  const moves = ['e4', 'e5', 'Nf3'];
  it('builds the mainline and adds variations', () => {
    const t = fromMoves(moves);
    expect(lineEnd(t, ROOT)).toBe('m3');
    const r = addMove(t, 'm1', 'c7c5');
    expect(r).not.toBeNull();
    expect(r!.tree.nodes.m1.children).toEqual(['m2', r!.id]);
    expect(mainlinePly(r!.tree, r!.id)).toBe(1);
    expect(pathTo(r!.tree, r!.id)).toEqual(['m0', 'm1', r!.id]);
  });
  it('reuses existing children and rejects illegal moves', () => {
    const t = fromMoves(moves);
    expect(addMove(t, 'm1', 'e7e5')!.id).toBe('m2');
    expect(addMove(t, 'm1', 'e2e4')).toBeNull();
  });
  it('adds lines, promotes and removes variations', () => {
    const t = fromMoves(moves);
    const a = addLine(t, 'm1', ['c7c5', 'g1f3']);
    expect(a.ids).toHaveLength(2);
    const b = addMove(a.tree, 'm1', 'e7e6')!;
    const p = promote(b.tree, b.id);
    expect(p.nodes.m1.children).toEqual(['m2', b.id, a.ids[0]]);
    const r = removeNode(p, a.ids[0]);
    expect(r.nodes[a.ids[1]]).toBeUndefined();
    expect(removeNode(r, 'm2')).toBe(r); // game moves stay
    expect(sameGame(r, fromMoves(moves))).toBe(true);
    expect(sameGame(r, fromMoves(['e4', 'e5']))).toBe(false);
  });
});

describe('lineInTree', () => {
  const t = fromMoves(['e4', 'e5', 'Nf3']);
  const pv = ['c7c5', 'g1f3', 'd7d6'];

  it('finds nothing of an unexplored line', () => {
    expect(lineInTree(t, 'm1', pv)).toEqual({ ids: [], whole: true });
  });

  it('is whole while the tree holds only (a start of) the line', () => {
    const part = addLine(t, 'm1', pv.slice(0, 2));
    expect(lineInTree(part.tree, 'm1', pv)).toEqual({ ids: part.ids, whole: true });
    const full = addLine(t, 'm1', pv);
    expect(lineInTree(full.tree, 'm1', pv)).toEqual({ ids: full.ids, whole: true });
  });

  it('is not whole once the user branches off, plays on or comments', () => {
    const full = addLine(t, 'm1', pv);
    const branch = addMove(full.tree, full.ids[0], 'b1c3')!;
    expect(lineInTree(branch.tree, 'm1', pv)).toEqual({ ids: full.ids, whole: false });
    const on = addMove(full.tree, full.ids[2], 'd2d4')!;
    expect(lineInTree(on.tree, 'm1', pv).whole).toBe(false);
    expect(lineInTree(setComment(full.tree, full.ids[1], 'note'), 'm1', pv).whole).toBe(false);
  });
});

describe('clocks', () => {
  const pgn = '[TimeControl "180+2"]\n\n1. e4 {[%clk 0:03:01]} 1... e5 {[%clk 0:02:59.5]} 2. Nf3 {[%clk 0:02:50]} *';
  it('parses clocks and time spent', () => {
    const c = parseClocks(pgn, '180+2', 3)!;
    expect(c.clocks).toEqual([181, 179.5, 170]);
    expect(c.spent[0]).toBe(1); // 180 - 181 + 2
    expect(c.spent[2]).toBe(13); // 181 - 170 + 2
  });
  it('handles missing clocks and formats', () => {
    expect(parseClocks('1. e4 e5', '600', 2)).toBeNull();
    expect(parseTimeControl('600')).toEqual({ base: 600, increment: 0 });
    expect(formatClock(597.8)).toBe('9:57');
    expect(formatClock(4.25)).toBe('0:04.3');
  });
});

describe('explain', () => {
  it('measures material along a line', () => {
    // 1. e4 d5 2. exd5: white is a pawn up
    expect(materialSwing(START, ['e2e4', 'd7d5', 'e4d5'], 'w')).toBe(1);
  });
  it('detects a knight fork', () => {
    // white knight to c7 forks king on e8 and rook on a8
    const fen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
    expect(forkTargets(fen, 'b5c7')).toHaveLength(2);
  });
  it('describes a hanging piece', () => {
    const fen = '4k3/8/8/8/8/8/3q4/R3K3 w - - 0 1';
    const m = {
      ply: 1,
      color: 'w',
      san: 'Ra7',
      uci: 'a1a7',
      fenBefore: fen,
      fenAfter: '4k3/R7/8/8/8/8/3q4/4K3 b - - 1 1',
      cls: 'blunder',
      loss: 50,
      accuracy: 10,
      winBefore: 10,
      winAfter: 0,
      scoreAfter: { mate: -1 },
      bestScore: { cp: -800 },
      bestPv: ['e1d2'],
      playedPv: ['a1a7', 'd2e1'],
      alternatives: [],
    } as unknown as MoveReview;
    expect(explainMove(m)[0]).toMatch(/checkmate in 1/);
  });

  const move = (
    fenBefore: string,
    playedPv: string[],
    bestPv: string[],
    more: Partial<MoveReview> = {},
  ): MoveReview => {
    const c = new Chess(fenBefore);
    const m = c.move(playedPv[0]);
    return {
      ply: 1,
      color: m.color,
      san: m.san,
      uci: playedPv[0],
      fenBefore,
      fenAfter: c.fen(),
      cls: 'blunder',
      loss: 30,
      accuracy: 10,
      winBefore: 55,
      winAfter: 20,
      scoreAfter: { cp: 0 },
      bestScore: { cp: 0 },
      bestUci: bestPv[0],
      bestSan: new Chess(fenBefore).move(bestPv[0]).san,
      bestPv,
      playedPv,
      alternatives: [],
      ...more,
    };
  };
  // the white knight goes to d4, where the queen takes it
  const KNIGHT = '3qk3/8/8/8/8/8/4N3/4K3 w - - 0 1';

  it('says whose mistake it was', () => {
    const m = move(KNIGHT, ['e2d4', 'd8d4'], ['e2g3', 'd8d1']);
    expect(explainMove(m, { you: 'w' })[0]).toBe('This hangs your knight: it can be taken on d4.');
    expect(explainMove(m, { you: 'b' })[0]).toBe("This hangs your opponent's knight: it can be taken on d4.");
    expect(explainMove(m)[0]).toBe("This hangs White's knight: it can be taken on d4.");
    const miss = move(START, ['e2e4'], ['d2d4'], { cls: 'miss' });
    expect(explainMove(miss, { you: 'b' }).at(-1)).toMatch(/^Your opponent let a good chance go/);
    for (const cls of ['inaccuracy', 'mistake', 'miss', 'blunder', 'brilliant', 'great'] as const) {
      expect(explainMove({ ...miss, cls }, { you: 'b' }).join(' ')).not.toMatch(/\byou\b|\byour\b(?! opponent)/i);
    }
  });
  it('does not call a defended piece hanging', () => {
    // the queen takes on d4 and is taken back; the knight and a later rook are what the line really loses
    const m = move('3qk3/8/8/8/8/4P3/4N3/R3K3 w - - 0 1', ['e2d4', 'd8d4', 'e1e2', 'd4a1'], ['e2g3']);
    expect(explainMove(m, { you: 'w' })[0]).toBe('This loses a rook and a knight.');
  });
  it('names what is really lost', () => {
    expect(describeLoss(['r'], ['b'])).toBe('the exchange');
    expect(describeLoss(['r', 'p'], ['n'])).toBe('the exchange and a pawn');
    expect(describeLoss(['p', 'p'], [])).toBe('two pawns');
    expect(describeLoss(['n'], ['p'])).toBe('a knight for a pawn');
    expect(describeLoss(['q', 'n'], ['r', 'b'])).toBe('the queen for a rook');
    // even trades, and a single pawn, are no loss
    expect(describeLoss(['b', 'r'], ['r', 'n'])).toBeNull();
    expect(describeLoss(['p'], [])).toBeNull();
    // a promoted piece that is taken cost its side a pawn
    expect(lineMaterial('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1', ['a7a8q', 'b8a8'], 'w')).toEqual({
      swing: -1,
      lost: ['p'],
      won: [],
    });
  });
  const reasons = (fen: string, played: string, best: string, more: Partial<MoveReview> = {}) =>
    explainReasons(move(fen, played.split(' '), best.split(' '), more), { you: 'w' }).map((r) => [
      r.role,
      r.kind,
      r.text,
    ]);
  it('names the tactic that wins the piece in the line', () => {
    // a knight that forks king and rook two moves later
    expect(reasons('r3k3/8/8/1N6/8/8/7P/4K3 w - - 0 1', 'h2h3 e8e7', 'b5c7 e8e7 c7a8')).toEqual([
      ['missed', 'fork', 'You missed the chance to win a rook with Nc7+, which forks the king and the rook on a8.'],
    ]);
    // the knight can't leave the king's diagonal
    expect(reasons('4k3/8/2n5/8/3P4/7P/8/4KB2 w - - 0 1', 'h3h4 e8e7', 'f1b5 e8f8 b5c6')[0]).toEqual([
      'missed',
      'pin',
      'You missed the chance to win a knight with Bb5: after Bb5 the knight on c6 is pinned to the king.',
    ]);
    const queen = 'r3k2r/pp1b2pp/nqp1pn2/3p4/3P4/P1N2N2/1PP1BPPP/R2Q1RK1 b kq - 2 13';
    expect(reasons(queen, 'b6b2 c3a4 e8g8 a4b2 d7e8', 'c6c5 d4c5')[0]).toEqual([
      'allowed',
      'trapped',
      'This loses the queen for a pawn: after Na4 the queen on b2 is trapped.',
    ]);
    // the pawn leaves the e-file and the queen behind it takes the bishop
    expect(reasons('k2q4/8/4bp2/4P3/8/8/4Q3/4K3 w - - 0 1', 'e1f2 f6e5', 'e5f6 a8b8 e2e6')[0]).toEqual([
      'missed',
      'discovered',
      'You missed the chance to win a bishop and a pawn with exf6, which uncovers an attack on the bishop on e6.',
    ]);
  });
  it('says what was lost only when the line keeps it', () => {
    // 1. Nf3 e4: the knight is attacked, and the line moves it away
    const opening = 'rnbqkbnr/pppp1ppp/8/4p3/8/7P/PPPPPPP1/RNBQKBNR w KQkq - 0 2';
    expect(reasons(opening, 'g1f3 e5e4 f3g1 d7d5', 'c2c4 c7c6')).toEqual([
      ['allowed', 'threat', 'Your opponent can reply e4, threatening your knight on f3.'],
    ]);
    // the same reply would come after the better move too: then it is not what was wrong with this one
    expect(reasons(opening, 'g1f3 e5e4 f3g1 d7d5', 'c2c4 c7c6', { bestUci: 'g1f3' })[0][1]).toBe('win-chance');
    // a pawn that goes, and one that comes back
    const pawn = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(reasons(pawn, 'f2f4 e5f4 g1f3 g7g5', 'g1f3 b8c6')[0]).toEqual([
      'allowed',
      'pawn',
      'This loses your pawn on f4 to exf4.',
    ]);
    expect(reasons(pawn, 'f2f4 e5f4 d2d4 g8f6 c1f4', 'g1f3 b8c6')[0][1]).toBe('win-chance');
    // a queen that can take back is a trade, not a threat
    const queens = 'r1bqkbnr/pppp1ppp/8/8/3QP3/8/PPP2PPP/RNB1KB1R b KQkq - 0 5';
    expect(reasons(queens, 'b7b6 b1c3', 'd8f6 e4e5')[0][1]).toBe('win-chance');
  });
  it('calls a mate on the back rank by its name', () => {
    const m = move(
      '4r1k1/1ppR1ppp/p7/n7/8/2P1NN2/PP3PPP/4R1K1 b - - 0 18',
      ['e8e3', 'd7d8', 'e3e8', 'd8e8'],
      ['g8f8'],
      {
        scoreAfter: { mate: 2 },
      },
    );
    expect(explainReasons(m, { you: 'w' })[0]).toEqual({
      kind: 'back-rank',
      role: 'allowed',
      text: 'This allows checkmate in 2 on the back rank.',
    });
  });
  it('a great move keeps an advantage only when there is one', () => {
    const m = move(START, ['e2e4'], ['e2e4'], { cls: 'great', winBefore: 50 });
    expect(explainMove(m, { you: 'w' })[0]).toMatch(/only good move here/);
    expect(explainMove({ ...m, winBefore: 70 }, { you: 'w' })[0]).toMatch(/keeps your advantage/);
  });
});

describe('phases, rating, retry', () => {
  it('detects phases', () => {
    const fens = [START, START, START];
    expect(detectPhases(fens, 0).middlegame).toBeNull();
    const endFen = '4k3/8/8/8/8/8/8/R3K2R w - - 0 40';
    const ph = detectPhases([START, endFen], 0);
    expect(ph.endgame).toBe(1);
    expect(phaseOf(1, ph)).toBe('endgame');
  });
  it('estimates rating monotonically', () => {
    for (const m of ['custom', 'chesscom'] as const) {
      expect(estimateRating(m, 90)!).toBeGreaterThan(estimateRating(m, 70)!);
      expect(estimateRating(m, 0)).toBe(100);
    }
    // lichess shows no estimate, and its accuracy hardly follows rating
    expect(estimateRating('lichess', 90)).toBeNull();
  });
  it('judges attempts by win% loss', () => {
    expect(judgeByWin(60, 59)).toBe('best');
    expect(judgeByWin(60, 56)).toBe('good');
    expect(judgeByWin(60, 40)).toBe('bad');
  });
});

describe('review integration', () => {
  const moves = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
  const mateFen = gameFens(moves)[6];
  const engine: Analyser = {
    analyse: async (fen) => {
      // after 3...Nf6?? white mates
      const best = fen === mateFen ? ['h5f7'] : ['e2e4', 'e7e5'];
      const lines =
        fen === mateFen
          ? [{ multipv: 1, depth: 10, mate: 1, pv: best }]
          : [
              { multipv: 1, depth: 10, cp: 0, pv: best },
              { multipv: 2, depth: 10, cp: -20, pv: ['d2d4'] },
            ];
      return { bestmove: best[0], lines };
    },
    stop() {},
    terminate() {},
  };

  it('fills best lines, retry list, ACPL and PGN export', async () => {
    const plies = await analyzeGame({ moves }, engine, { depth: 8, multipv: 2 });
    const r = buildReview({ moves, opening: { eco: '', name: '', family: '', plies: 0 } }, plies, 'lichess');
    const nf6 = r.moves[5];
    expect(nf6.cls).toBe('blunder');
    expect(nf6.playedPv[0]).toBe('g8f6');
    expect(nf6.playedPv[1]).toBe('h5f7');
    expect(retryList(r, 'b').map((m) => m.san)).toContain('Nf6');
    expect(judgeAttempt(nf6, nf6.uci)).toBe('bad');
    expect(r.acpl.b).toBeGreaterThan(r.acpl.w);
    const pgn = exportPgn({
      pgn: '[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 *',
      tree: fromMoves(moves),
      review: r,
      clocks: null,
      annotator: 'x',
    });
    expect(pgn).toContain('[Annotator "x"]');
    expect(pgn).toContain('3. Bc4 { [%eval 0.00] } Nf6 $4');
    expect(pgn).toContain('[%eval');
    expect(pgn.trim().endsWith('1-0')).toBe(true);
  });
});
