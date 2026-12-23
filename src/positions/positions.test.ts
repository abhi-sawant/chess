import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addGames, deleteGames } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import { bookKeys, createAnswers, leaveOf, type BookLeave, type MyExplorerResult } from './answers';
import { BLOCK, fillPositions, gameKeys, INDEX_VERSION, packBlock, type Block, type Blocks } from './positionIndex';

let db: ChessDB;
let n = 0;
beforeEach(() => {
  db = new ChessDB(`positions-${++n}`);
});
afterEach(() => db.delete());

const game = (id: string, moves: string, result: Game['result'] = '1-0', myColor?: Game['myColor']): Game => ({
  id,
  platform: 'other',
  playedAt: '2024-01-01T00:00:00Z',
  timeControl: '',
  timeClass: 'other',
  white: 'a',
  black: 'b',
  result,
  termination: 'resignation',
  moves: moves ? moves.split(' ') : [],
  pgn: '',
  opening: { eco: '', name: '', family: '', plies: 0 },
  myColor,
});

const QGD = 'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq - 0 3';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('the position index', () => {
  const explore = async (fen: string, more: { sans?: string[]; color?: 'white' | 'black' } = {}) => {
    const r = (await createAnswers(db)({ op: 'explore', fen, ...more })) as MyExplorerResult;
    return { ...r, moves: r.moves.map((m) => [m.san, m.white, m.draws, m.black]) };
  };

  it('finds games by any move order, once each, and what they went on with', async () => {
    await addGames(db, [
      game('a', 'd4 d5 c4 e6 Nc3', '1-0', 'white'),
      game('b', 'c4 e6 d4 d5 Nf3', '0-1', 'black'),
      game('c', 'd4 e6 c4 d5 Nc3', '1/2-1/2', 'white'),
      game('d', 'd4 d5 c4 e6', '1-0', 'white'),
      // there twice, and first gone on with Nc3
      game('e', 'd4 d5 c4 e6 Nf3 Nf6 Ng1 Ng8 Nc3', '1-0', 'white'),
      game('f', 'e4 e5'),
    ]);
    await fillPositions(db, new Map());
    expect(await explore(QGD)).toMatchObject({
      white: 3,
      draws: 1,
      black: 1,
      left: 0,
      moves: [
        ['Nc3', 1, 1, 0],
        ['Nf3', 1, 0, 1],
      ],
    });
    expect(await explore(QGD, { color: 'black' })).toMatchObject({ white: 0, black: 1, moves: [['Nf3', 0, 0, 1]] });
    expect((await explore(START)).white).toBe(4);
    expect((await explore('not a position')).moves).toEqual([]);
    expect(await createAnswers(db)({ op: 'games', fen: QGD })).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('goes on by the same moves past the indexed ones', async () => {
    const shuffle = 'Nf3 Nf6 Ng1 Ng8 '.repeat(7);
    const sans = (shuffle + 'e4 e5 d4').split(' ');
    await addGames(db, [
      game('a', `${shuffle}e4 e5 d4 exd4`),
      game('b', `${shuffle}e4 e5 d4 d6`),
      game('c', `${shuffle}e4 e5 f4 d6`),
    ]);
    await fillPositions(db, new Map());
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/3PP3/8/PPP2PPP/RNBQKBNR b KQkq - 0 2';
    expect(await explore(fen, { sans })).toMatchObject({
      anyOrder: false,
      moves: [
        ['exd4', 1, 0, 0],
        ['d6', 1, 0, 0],
      ],
    });
  });

  it('knows what was played next from the last indexed position, by any move order', async () => {
    const way = ['Nf3 Nf6 Ng1 Ng8 '.repeat(7), 'Nc3 Nc6 Nb1 Nb8 '.repeat(7)].map((s) => `${s}e4 e5`);
    await addGames(db, [game('a', `${way[0]} d4 exd4`), game('b', `${way[1]} Nf3`, '0-1'), game('c', way[0])]);
    await fillPositions(db, new Map());
    const fen = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';
    expect(await explore(fen, { sans: way[0].split(' ') })).toMatchObject({
      white: 2,
      black: 1,
      moves: [
        ['d4', 1, 0, 0],
        ['Nf3', 0, 0, 1],
      ],
    });
  });

  it('follows added, deleted and restored games, in full blocks', async () => {
    const many = Array.from({ length: BLOCK + 20 }, (_, i) => game(`g${i}`, 'e4 e5'));
    await addGames(db, many);
    const blocks: Blocks = new Map();
    const left: number[] = [];
    await fillPositions(db, blocks, (k) => left.push(k));
    expect(left).toEqual([20, 0]);
    const ids = async () => (await db.positions.toArray()).flatMap((b) => b.ids.split('\n')).sort();
    const library = async () => (await db.games.toCollection().primaryKeys()).sort();
    expect(await ids()).toEqual(await library());

    await deleteGames(db, ['g3', 'g530']);
    await addGames(db, [game('new', 'e4 c5')]);
    await fillPositions(db, blocks);
    expect(await ids()).toEqual(await library());
    expect((await db.positions.toArray()).every((b) => b.results.length <= BLOCK)).toBe(true);

    await addGames(db, [many[3]]);
    await fillPositions(db, new Map());
    expect(await ids()).toEqual(await library());
    expect(await fillPositions(db, blocks)).toBe(false);

    await db.games.clear();
    await fillPositions(db, blocks);
    expect(await db.positions.count()).toBe(0);
  });

  it('puts right what another tab or version left', async () => {
    const [a, b] = [game('a', 'e4'), game('b', 'd4')];
    await addGames(db, [a, b]);
    await db.positions.bulkAdd([
      packBlock([a, b].map(gameKeys)),
      packBlock([gameKeys(a)]),
      { ...packBlock([gameKeys(b)]), v: INDEX_VERSION + 1 },
    ]);
    await fillPositions(db, new Map());
    const rows = await db.positions.toArray();
    expect(rows.flatMap((r) => r.ids.split('\n')).sort()).toEqual(['a', 'b']);
    expect(rows.every((r) => r.v === INDEX_VERSION)).toBe(true);
  });
});

it('finds where games leave the book', () => {
  const book = bookKeys({ lines: ['d4 d5 c4 e6', 'd4 d5 c4 e6 Nc3 Nf6'].map((l) => l.split(' ')), played: [] });
  const leave = (moves: string): BookLeave | undefined => {
    const { ids, ...rest } = packBlock([gameKeys(game('x', moves))]);
    return leaveOf({ ids: [ids], ...rest } satisfies Block & { v: number }, 0, book);
  };
  expect(leave('d4 d5 Nf3 e6')?.ply).toBe(3);
  // out of it at move 1, back by another order, then out at move 3
  expect(leave('c4 e6 d4 d5 Nf3')?.ply).toBe(5);
  // still in it, and at the end of its line: nobody left
  expect(leave('d4 d5 c4')).toBeUndefined();
  expect(leave('d4 d5 c4 e6 Nc3 Nf6 Bg5')).toBeUndefined();
  expect(leave('a3 a6')?.ply).toBe(1);
});
