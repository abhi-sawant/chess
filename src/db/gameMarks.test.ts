import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeMarks, saveMark } from './gameMarks';
import { db, type Game } from './schema';

describe('the star and the lesson of a game', () => {
  beforeEach(async () => {
    await db.gameMarks.clear();
    await db.games.put({ id: 'g1' } as Game);
  });

  it('are one row, which goes when both are gone', async () => {
    await saveMark(db, 'g1', { star: true });
    const first = await db.gameMarks.get('g1');
    await saveMark(db, 'g1', { note: 'Castle first' });
    const second = await db.gameMarks.get('g1');
    expect(second).toMatchObject({ star: true, note: 'Castle first' });
    expect(second!.updatedAt > first!.updatedAt).toBe(true);
    await saveMark(db, 'g1', { note: 'Castle first' });
    expect(await db.gameMarks.get('g1')).toEqual(second);
    await saveMark(db, 'g1', { star: false });
    await saveMark(db, 'g1', { note: '  ' });
    expect(await db.gameMarks.count()).toBe(0);
  });

  it('are not written for a game that is gone', async () => {
    await saveMark(db, 'deleted', { star: true });
    expect(await db.gameMarks.count()).toBe(0);
  });

  it('are stored at once while an import holds the games', async () => {
    let busy = true;
    const work = db.transaction('rw', db.games, async () => {
      while (busy) await db.games.count();
    });
    const saved = saveMark(db, 'g1', { note: 'Castle first' });
    await vi.waitFor(async () => expect((await db.gameMarks.get('g1'))?.note).toBe('Castle first'));
    busy = false;
    await Promise.all([work, saved]);
    expect(await db.gameMarks.count()).toBe(1);
  });

  it('merge without losing what only one device has', () => {
    const mark = (star: boolean, note: string, day: number) => ({
      gameId: 'g1',
      star,
      note,
      updatedAt: `2026-12-0${day}T00:00:00.000Z`,
    });
    expect(mergeMarks(mark(true, '', 1), mark(false, 'x', 2))).toEqual({
      merged: { gameId: 'g1', star: true, note: 'x', updatedAt: '2026-12-02T00:00:00.001Z' },
    });
    expect(mergeMarks(mark(true, 'old', 1), mark(true, 'new', 2))).toBe('remote');
    expect(mergeMarks(mark(true, 'new', 2), mark(true, 'old', 1))).toBe('local');
  });
});
