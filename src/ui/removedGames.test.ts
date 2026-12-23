import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { addGames } from '../db/gameFacts';
import { db } from '../db/schema';
import { normalizeGame } from '../import/normalizeGame';
import { deleteForUser, forgetRemoved, lastRemoved, undoRemoved } from './removedGames';

it('keeps the Undo bar until the games are back, so the tab is not closed on a restore that is still running', async () => {
  const game = normalizeGame('[White "A"]\n[Black "B"]\n[Result "1-0"]\n[UTCDate "2024.01.01"]\n\n1. e4 e5 1-0');
  await addGames(db, [game]);
  await deleteForUser([game.id]);
  expect(await db.games.count()).toBe(0);
  const undo = undoRemoved();
  forgetRemoved(); // its time runs out meanwhile
  expect(lastRemoved()?.restoring).toBe(true);
  expect(await undo).toBeUndefined();
  expect(lastRemoved()).toBeUndefined();
  expect(await db.games.count()).toBe(1);
});
