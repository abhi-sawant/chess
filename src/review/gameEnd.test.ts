import { describe, expect, it } from 'vitest';
import { puzzlesFromGame } from '../puzzles/fromGames';
import { buildReview, type ReviewGame } from './buildReview';
import { gameFens } from './analyzeGame';
import { endedByRule, endedWhiteWin } from './moves';
import { exportPgn } from './pgnExport';
import { addMove, fromMoves, ROOT, setComment } from './tree';
import type { PlyAnalysis, StoredReview } from './types';
import { moveScoreText } from './winProbability';

const REPEAT = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];
/** White is a rook up all game, as far as the engine sees */
const plies = (moves: string[]): PlyAnalysis[] =>
  gameFens(moves).map((fen) => ({
    fen,
    lines: [{ multipv: 1, depth: 16, cp: 600, pv: [fen.includes(' w ') ? 'e2e4' : 'e7e5'] }],
  }));
const game = (result: '1-0' | '1/2-1/2'): ReviewGame => ({
  moves: REPEAT,
  opening: { eco: '', name: '', plies: 0 } as ReviewGame['opening'],
  result,
});

describe('the end of a game', () => {
  it('knows a finished position without an engine', () => {
    expect(endedWhiteWin('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toBe(0);
    expect(endedWhiteWin('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBe(50);
    expect(endedWhiteWin('8/8/4k3/8/8/4K3/8/8 w - - 0 1')).toBe(50);
    expect(endedWhiteWin('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBeUndefined();
    expect(endedWhiteWin('nonsense')).toBeUndefined();
  });

  it('scores a repetition as the draw it was', () => {
    expect(endedByRule(REPEAT, '1/2-1/2')).toBe(true);
    expect(endedByRule(REPEAT, '1-0')).toBe(false);
    const drawn = buildReview(game('1/2-1/2'), plies(REPEAT), 'lichess');
    expect(drawn.whiteWin.at(-1)).toBe(50);
    expect(drawn.whiteWin.at(-2)).toBeGreaterThan(80);
    expect(buildReview(game('1-0'), plies(REPEAT), 'lichess').whiteWin.at(-1)).toBeGreaterThan(80);
  });

  it('does not touch the stored analysis', () => {
    const stored = plies(REPEAT);
    buildReview(game('1/2-1/2'), stored, 'lichess');
    expect(stored.at(-1)!.lines).toHaveLength(1);
  });

  it('writes no evaluation after mate', () => {
    const moves = ['f3', 'e5', 'g4', 'Qh4#'];
    const p = plies(moves);
    p[4] = { fen: p[4].fen, lines: [], terminalWhiteWin: 0 };
    const review = buildReview(
      { moves, opening: { eco: '', name: '', plies: 0 } as ReviewGame['opening'] },
      p,
      'lichess',
    );
    expect(moveScoreText(review.moves[3])).toBe('#');
    const pgn = exportPgn({ pgn: '', tree: fromMoves(moves), review, clocks: null });
    expect(pgn).toContain('Qh4#');
    expect(pgn.slice(pgn.indexOf('Qh4#'))).not.toContain('%eval');
  });
});

describe('exported PGN', () => {
  it('keeps headers with brackets, and writes drawings and comments on one line', () => {
    let tree = fromMoves(['e4', 'e5']);
    const v = addMove(tree, 'm1', 'c7c5')!;
    tree = setComment(v.tree, v.id, 'Sicilian\n\nis {better}');
    const pgn = exportPgn({
      pgn: '[Event "Club [A] night"]\n[White "O\\"Neil"]\n[Result "*"]\n\n1. e4 e5 *',
      tree,
      review: null,
      clocks: null,
      shapes: {
        [ROOT]: [{ from: 'e2', to: 'e4', brush: 'green' }],
        [v.id]: [
          { from: 'c5', brush: 'red' },
          { from: 'g1', to: 'f3', brush: 'blue' },
          { from: 'b1', to: 'c3', brush: 'yellow' },
        ],
      },
    });
    expect(pgn).toContain('[Event "Club [A] night"]');
    expect(pgn).toContain('[White "O\\"Neil"]');
    expect(pgn).toContain('{ [%cal Ge2e4] } 1. e4');
    expect(pgn).toContain('[%csl Rc5] [%cal Bg1f3,Yb1c3]');
    expect(pgn.replace(/\n/g, ' ')).toContain('Sicilian is better');
  });
});

describe('puzzles from a drawn game', () => {
  it('judge the last move like the review', () => {
    const g = { ...game('1/2-1/2'), id: 'g', myColor: 'black' as const };
    const p = plies(REPEAT).map((x) => ({ ...x, lines: [{ ...x.lines[0], cp: -600 }] }));
    const stored = { gameId: 'g', plies: p, version: 1 } as unknown as StoredReview;
    const last = buildReview(g, p, 'lichess').moves[7];
    expect(last.cls).toBe('blunder');
    const list = puzzlesFromGame(g as never, stored, 'lichess');
    expect(list).toHaveLength(1);
  });
});
