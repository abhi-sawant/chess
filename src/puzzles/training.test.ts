import 'fake-indexeddb/auto';
import { Chess } from 'chess.js';
import { describe, expect, it, vi } from 'vitest';
import { ChessDB, type Game } from '../db/schema';
import { putGames, putReviews } from '../db/gameFacts';
import { fillReviewFacts } from '../review/reviewFacts';
import type { MoveReview, PlyAnalysis } from '../review/types';
import { behind, pickedMove } from './behind';
import { addCard } from './cards';
import type { PuzzleMeta } from './codec';
import { ownPuzzle } from './fromGames';
import { guessable, guessScore, judgeGuess } from './guess';
import { offlineFiles, sizeOf } from './offline';
import { pickMany } from './picker';
import { cycleStats, furtherSet, leftInCycle, newSet, openCycle, withResult } from './sets';
import { findSpot, spotsIn, windowAround } from './spot';
import { addSolve } from './store';
import type { Puzzle } from './types';

const MATE = ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qxf7#'];

/** The scholar's mate, reviewed: level until Black's Nf6 lets the mate in, where g6 was best. */
function mateGame() {
  const c = new Chess();
  const plies: PlyAnalysis[] = [];
  for (let i = 0; i <= MATE.length; i++) {
    const next = MATE[i] && new Chess(c.fen()).move(MATE[i]);
    const uci = next ? next.from + next.to : '';
    const lines =
      i === 5
        ? [
            { multipv: 1, depth: 10, cp: 20, pv: ['g7g6'] },
            { multipv: 2, depth: 10, cp: 30, pv: ['d8e7'] },
            { multipv: 3, depth: 10, cp: 900, pv: ['a7a6'] },
          ]
        : i === 6
          ? [{ multipv: 1, depth: 10, mate: 1, pv: [uci] }]
          : [
              { multipv: 1, depth: 10, cp: 20, pv: [uci] },
              { multipv: 2, depth: 10, cp: 20, pv: ['a2a3'] },
            ];
    plies.push(next ? { fen: c.fen(), lines } : { fen: c.fen(), lines: [], terminalWhiteWin: 100 });
    if (MATE[i]) c.move(MATE[i]);
  }
  const game = {
    id: 'm1',
    moves: MATE,
    pgn: '',
    white: 'a',
    black: 'me',
    result: '1-0',
    myColor: 'black',
    myRating: 1400,
    opponent: 'a',
    playedAt: '2026-01-01T00:00:00Z',
    opening: { eco: 'C20', name: 'KP', family: 'KP', plies: 0 },
  } as unknown as Game;
  return { game, plies };
}

const puzzle = (id: string, rating = 1500) => ({ id, rating, fen: '', moves: [], themes: [] }) as unknown as Puzzle;

describe('puzzle sets', () => {
  const three = () => newSet([puzzle('a'), puzzle('b'), puzzle('c')], 'mix', 1500, new Date('2026-01-01'));

  it('count a cycle in order, with the time corrected when a puzzle is over', () => {
    let s = withResult(three(), 0, 'a', { ok: false, ms: 1000 });
    s = withResult(s, 0, 'a', { ms: 8000 });
    expect(s.cycles[0].results).toEqual([{ ok: false, ms: 8000 }]);
    expect(leftInCycle(s).map((p) => p.id)).toEqual(['b', 'c']);
    // not next in line, or its time alone
    expect(withResult(s, 0, 'c', { ok: true, ms: 1 })).toBe(s);
    expect(withResult(s, 0, 'b', { ms: 1 })).toBe(s);
    s = withResult(withResult(s, 0, 'b', { ok: true, ms: 1000 }), 0, 'c', { ok: true, ms: 3000 });
    expect(cycleStats(s, s.cycles[0])).toEqual({ played: 3, solved: 2, pct: 67, ms: 12000, done: true });
    expect(openCycle(s)).toBeUndefined();
    expect(leftInCycle(s)).toHaveLength(3); // the next cycle
    expect(withResult(s, 1, 'a', { ok: true, ms: 1 }).cycles).toHaveLength(2);
  });

  it('keep the copy that got further', () => {
    const a = withResult(three(), 0, 'a', { ok: true, ms: 1 }, new Date('2026-01-02'));
    const later = { ...three(), updatedAt: '2026-01-05' };
    expect(furtherSet(a, later)).toBe('a');
    expect(furtherSet(later, a)).toBe('b');
    expect(furtherSet(three(), later)).toBe('b');
  });

  it('put no missed puzzle on repeat', async () => {
    const db = new ChessDB('sets-test');
    const at = { solved: false, hinted: false, ms: 1, puzzleRating: 1500, themes: [], fen: '', firstMove: '' };
    await addSolve(db, { ...at, puzzleId: 'a', at: '2026-01-01', mode: 'set' }, puzzle('a'));
    expect(await db.puzzleCards.count()).toBe(0);
    await addCard(db, 'g-m1-6', 1400);
    expect((await db.puzzleCards.get('g-m1-6'))?.rating).toBe(1400);
    await db.delete();
  });
});

const shard = (band: number, i = 0, count = 20000) => ({ file: `${band}-${i}`, band, count, themes: {}, openings: {} });

describe('many puzzles at once', () => {
  it('are different ones near the target, without those seen', async () => {
    const meta = { shards: [shard(1450), shard(1500)], themes: [], openings: [] } as unknown as PuzzleMeta;
    const load = (file: string) =>
      Promise.resolve(
        Array.from({ length: 60 }, (_, i) => ({
          ...puzzle(`${file}-${i}`, Number(file.slice(0, 4)) + (i % 50)),
          popularity: 90,
          rd: 75,
        })),
      );
    const exclude = new Set(['1500-0-0', '1500-0-1']);
    const got = await pickMany(meta, load, { angle: 'mix', target: 1520, exclude, rand: Math.random, count: 50 });
    expect(new Set(got.map((p) => p.id)).size).toBe(50);
    expect(got.some((p) => exclude.has(p.id))).toBe(false);
    expect(got.every((p) => Math.abs(p.rating - 1520) < 100)).toBe(true);
  });
});

describe('puzzles for offline use', () => {
  const bands = Array.from({ length: 50 }, (_, i) => 400 + i * 50);
  const meta = { shards: bands.flatMap((b) => [shard(b, 0), shard(b, 1)]) } as unknown as PuzzleMeta;

  it('cover the runs from the start and training around the target, once', () => {
    const files = offlineFiles(meta, 1500, 1500, new Set());
    const got = files.map((s) => s.band);
    expect(new Set(got).size).toBe(got.length);
    expect(Math.min(...got)).toBeLessThanOrEqual(700);
    expect(Math.max(...got)).toBeLessThanOrEqual(1950);
    expect(got).toEqual(expect.arrayContaining([1450, 1500]));
    expect(sizeOf(files)).toBeLessThan(25e6);
    // nothing twice once it is here
    expect(offlineFiles(meta, 1500, 1500, new Set(files.map((s) => s.file)))).toEqual([]);
  });
});

describe('an earlier position', () => {
  it('lags up to four half-moves, and starts further back in your own games', async () => {
    const db = new ChessDB('behind-test');
    const { game, plies } = mateGame();
    await putGames(db, [game]);
    await putReviews(db, [{ gameId: 'm1', engine: 'lite', depth: 8, multipv: 3, version: 2, createdAt: '1', plies }]);
    const own = (await ownPuzzle(db, 'g-m1-6', 'lichess'))!;
    expect(behind(own, 1).moves.map((m) => m.san)).toEqual(['e5', 'Bc4', 'Nc6', 'Qh5']);
    expect(behind(own, 1).fen).toBe(plies[1].fen);
    await db.delete();
    const start = new Chess().fen();
    const lichess = { fen: start, moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'] } as Puzzle;
    expect(behind(lichess, 1)).toMatchObject({ fen: start, last: undefined });
    expect(behind(lichess, 1).moves).toHaveLength(1);
    expect(behind(lichess, 5)).toMatchObject({ last: 'e2e4' });
    expect(behind(lichess, 5).moves).toHaveLength(4);
  });

  it('takes a move by its squares', () => {
    expect(pickedMove(new Chess().fen(), 'g1', 'f3')).toEqual({ uci: 'g1f3', promotes: false });
    expect(pickedMove(new Chess().fen(), 'g1', 'g3')).toBeUndefined();
    expect(pickedMove('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a7', 'a8')).toEqual({ uci: 'a7a8', promotes: true });
  });
});

describe('guess the move', () => {
  const { game, plies } = mateGame();
  const spots = () => spotsIn(game, { plies }, 'lichess', new Set(), () => 0);
  const alt = (uci: string, cp: number) => ({ uci, san: '', score: { cp }, pv: [uci] });
  const move = (over: Partial<MoveReview> = {}): MoveReview =>
    ({
      ply: 5,
      color: 'w',
      uci: 'd2d3',
      fenBefore: new Chess().fen(),
      bestUci: 'e2e4',
      winBefore: 52,
      winAfter: 20,
      alternatives: [alt('e2e4', 20), alt('d2d4', 15), alt('g2g4', -300)],
      ...over,
    }) as unknown as MoveReview;

  it('judges by the stored lines, and says when it cannot', () => {
    const m = move();
    expect(judgeGuess(m, 'e2e4')).toBe('best');
    expect(judgeGuess(m, 'd2d4')).toBe('best');
    expect(judgeGuess(m, 'g2g4')).toBe('bad');
    expect(judgeGuess(m, 'd2d3')).toBe('bad'); // the move of the game
    expect(judgeGuess(m, 'a2a3')).toBe('bad'); // worse than a third line that is bad already
    expect(judgeGuess(move({ alternatives: [alt('e2e4', 20), alt('d2d4', 15)] }), 'a2a3')).toBe('unknown');
    const mate = move({ fenBefore: plies[6].fen, bestUci: 'c4f7', alternatives: [alt('c4f7', 900)] });
    expect(judgeGuess(mate, 'h5f7')).toBe('best');
  });

  it('leaves out the book, forced moves and the other side', () => {
    const review = {
      moves: [move({ ply: 1 }), move({ ply: 3, alternatives: [alt('e2e4', 1)] }), move({ ply: 4, color: 'b' }), move()],
    } as never;
    expect(guessable(review, 'w', 2).map((m) => m.ply)).toEqual([5]);
  });

  it('compares your score with the moves of the game', () => {
    const open = move({ alternatives: [alt('e2e4', 20), alt('d2d4', 15)] });
    const s = guessScore([move(), move(), open], ['e2e4', 'g2g4', 'a2a3']);
    expect(s).toMatchObject({ best: 1, bad: 1, unknown: 1, pct: 50, gamePct: 0 });
    expect(s.missed.map((x) => x.uci)).toEqual(['g2g4']);
  });

  it('finds the blunder to ask about', async () => {
    const [s, ...more] = spots();
    expect(more).toEqual([]);
    expect(s).toMatchObject({ id: 'm1-6', ply: 6, mine: true, best: { uci: 'g7g6' }, win: 2 });
    expect(s.moves[s.at].san).toBe('Nf6');
    expect(s.at).toBeGreaterThan(0);
    expect(spotsIn(game, { plies }, 'lichess', new Set(['m1-6']), () => 0)).toEqual([]);
    const db = new ChessDB('spot-test');
    await putGames(db, [game]);
    await putReviews(db, [{ gameId: 'm1', engine: 'lite', depth: 8, multipv: 3, version: 2, createdAt: '1', plies }]);
    expect((await findSpot(db, 'lichess', new Set()))?.id).toBe('m1-6');
    expect(await findSpot(db, 'lichess', new Set(['m1-6']))).toBeUndefined();
    // the facts of the review say so without loading it
    await fillReviewFacts(db);
    expect(await db.reviewFacts.count()).toBe(1);
    const get = vi.spyOn(db.reviews, 'get');
    expect(await findSpot(db, 'lichess', new Set(['m1-6']))).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
    expect((await findSpot(db, 'lichess', new Set(['other-6'])))?.id).toBe('m1-6');
    await db.delete();
  });

  it('shows no second mistake next to the blunder', () => {
    const cls = (s: string) =>
      [...s].map((c) => ({ cls: c === 'x' ? 'blunder' : c === 'm' ? 'mistake' : 'none' }) as const);
    expect(windowAround(cls('mooooxoooo'), 5, () => 0)).toEqual({ start: 1, end: 9 });
    expect(windowAround(cls('oomxoooo'), 3, () => 0)).toBeUndefined(); // the blunder would be first
    expect(windowAround(cls('oomoxomo'), 4, () => 0)).toBeUndefined();
    expect(windowAround(cls('oooox'), 4, () => 0)).toEqual({ start: 0, end: 5 });
  });
});
