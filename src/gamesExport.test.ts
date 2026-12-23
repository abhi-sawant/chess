import 'fake-indexeddb/auto';
import { beforeAll, expect, it } from 'vitest';
import { addGames, putReviews } from './db/gameFacts';
import { db } from './db/schema';
import { gamesPgn } from './gamesExport';
import { extract } from './import/detect';
import { normalizeGame } from './import/normalizeGame';
import { fromMoves, setComment, ROOT } from './review/tree';
import type { StoredReview } from './review/types';

const pgn = (n: number) =>
  `[Event "Game ${n}"]\n[White "A${n}"]\n[Black "B"]\n[Result "1-0"]\n[UTCDate "2024.01.0${n}"]\n[UTCTime "10:00:00"]\n\n1. e4 {[%clk 0:05:00]} f6 2. d4 g5 3. Qh5# 1-0\n\n\n`;
const ids: string[] = [];

beforeAll(async () => {
  const games = [1, 2, 3].map((n) => normalizeGame(pgn(n)));
  await addGames(db, games);
  ids.push(...games.map((g) => g.id));
  const { nodes } = fromMoves(games[0].moves);
  const plies = [0, 1, 2, 3, 4, 5].map((i) => ({
    fen: nodes[`m${i}`].fen,
    lines: i < 5 ? [{ cp: i * 10, pv: [nodes[`m${i + 1}`].uci] }] : [],
    terminalWhiteWin: i < 5 ? undefined : 100,
  }));
  await putReviews(db, [
    { gameId: ids[0], version: 2, engine: 'lite', depth: 16, createdAt: 'x', plies },
  ] as unknown as StoredReview[]);
  const tree = setComment(fromMoves(games[1].moves), ROOT, 'My note');
  await db.annotations.put({ gameId: ids[1], tree, shapes: {}, updatedAt: 'x' });
});

it('writes the games as they were imported, in the order asked for, with one blank line between them', async () => {
  const text = await (await gamesPgn([ids[2], 'gone', ids[0]], {})).text();
  expect(text).toBe(`${pgn(3).trim()}\n\n${pgn(1).trim()}\n\n`);
  expect(extract(text).items).toHaveLength(2);
});

it('adds reviews and notes, and leaves a game with neither as it was', async () => {
  const seen: number[] = [];
  const text = await (await gamesPgn(ids, { annotated: 'lichess', onProgress: (n) => seen.push(n) })).text();
  expect(seen).toEqual([3]);
  expect(text).toMatch(/\[Annotator "Chess Stats \(.*depth 16, .* method\)"\]/);
  expect(text).toContain('[%eval');
  expect(text).toContain('{ My note }');
  expect(text).toContain(pgn(3).trim());
  const items = extract(text).items;
  expect(items.map((i) => normalizeGame(i.pgn).id)).toEqual(ids);
});
