import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ChessDB } from '../db/schema';
import {
  addOldMisses,
  afterAttempt,
  cardGone,
  countCards,
  dueCards,
  OLD_PER_DAY,
  oldMisses,
  PER_DAY,
  stopCard,
} from './cards';
import { addSolve, saveRun } from './store';
import type { Puzzle, PuzzleAttempt } from './types';

const day = (n: number, h = 0) => new Date(2026, 11, 23 + n, h);
let n = 0;
let db: ChessDB;
const open = () => (db = new ChessDB(`cards-test-${n++}`));
afterEach(() => db.delete());

const attempt = (puzzleId: string, over: Partial<PuzzleAttempt> = {}): PuzzleAttempt => ({
  puzzleId,
  at: new Date(2026, 5, 1, 0, 0, n++).toISOString(),
  mode: 'casual',
  solved: false,
  hinted: false,
  ms: 1,
  puzzleRating: 1500,
  themes: [],
  fen: '',
  firstMove: 'e2e4',
  ...over,
});
const puzzle = (id: string) => ({ id, fen: '', moves: ['e2e4', 'e7e5'], rating: 1500 }) as unknown as Puzzle;

describe('missed puzzles', () => {
  it('get a card with the puzzle on it; a clean solve gets none', async () => {
    open();
    await addSolve(db, attempt('missed'), puzzle('missed'));
    await addSolve(db, attempt('hinted', { solved: true, hinted: true }), puzzle('hinted'));
    await addSolve(db, attempt('clean', { solved: true }), puzzle('clean'));
    await saveRun(
      db,
      { mode: 'storm', at: '2026-06-01T00:00:00Z', puzzles: [] } as never,
      attempt('storm', { mode: 'storm' }),
      puzzle('storm'),
    );
    const cards = await db.puzzleCards.toArray();
    expect(cards.map((c) => c.id).sort()).toEqual(['hinted', 'missed', 'storm']);
    expect(cards.every((c) => c.puzzle?.moves.length === 2)).toBe(true);
    expect((await countCards(db)).due).toBe(0); // tomorrow at the earliest
  });

  it('are spread out when there are many in one day', async () => {
    open();
    for (let i = 0; i < PER_DAY + 3; i++) await addSolve(db, attempt(`p${i}`), puzzle(`p${i}`));
    const now = new Date();
    const at = (d: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, 12);
    expect((await countCards(db, at(1))).due).toBe(PER_DAY);
    expect((await countCards(db, at(2))).due).toBe(PER_DAY + 3);
  });

  it('come back after longer and longer breaks until they are known, and a miss starts over', () => {
    const card = {
      id: 'a',
      rating: 1500,
      reps: 0,
      interval: 1,
      ease: 2.5,
      lapses: 0,
      due: day(1).toISOString(),
      lastAt: '',
      updatedAt: '',
    };
    const clean = { solved: true, hinted: false };
    let c = afterAttempt(card, clean, new Date(card.due));
    const waits = [c.interval];
    while (!c.off) waits.push((c = afterAttempt(c, clean, new Date(c.due))).interval);
    expect(waits).toEqual([3, 8, 21, 56]);
    expect(c.off).toBe('known');

    const missed = afterAttempt(card, { solved: false, hinted: false }, day(1, 9));
    expect(missed.interval).toBe(0);
    expect(new Date(missed.due).getTime() - day(1, 9).getTime()).toBe(10 * 60_000);
    const hinted = afterAttempt({ ...card, interval: 8 }, { solved: true, hinted: true }, day(1, 9));
    expect(hinted.interval).toBe(4);
  });

  it('stop coming back when asked to, until missed again', async () => {
    open();
    await addSolve(db, attempt('a'), puzzle('a'));
    await stopCard(db, 'a');
    expect(await countCards(db, day(400))).toEqual({ due: 0, active: 0, known: 0, next: undefined });
    expect(await oldMisses(db)).toEqual([]);
    await addSolve(db, attempt('a', { solved: true }), puzzle('a'));
    expect((await countCards(db)).active).toBe(0);
    await addSolve(db, attempt('a'), puzzle('a'));
    expect((await countCards(db)).active).toBe(1);
  });

  it('of a game that is not reviewed on this device wait, and stay on repeat elsewhere', async () => {
    open();
    await db.puzzleAttempts.bulkAdd([attempt('g-game1-12', { mode: 'mine' }), attempt('dropped')]);
    await addOldMisses(db, day(0));
    const before = (await db.puzzleCards.get('g-game1-12'))!;
    await cardGone(db, 'g-game1-12', day(1, 9));
    // the same stamp: sync doesn't send it to the device that has the review
    expect(await db.puzzleCards.get('g-game1-12')).toEqual({ ...before, due: day(8).toISOString() });
    await cardGone(db, 'dropped', day(1, 9));
    expect((await db.puzzleCards.get('dropped'))?.off).toBe('stopped');
    // reviewed here, but there is no puzzle in it
    await db.games.put({ id: 'game1' } as never);
    await db.reviews.put({ gameId: 'game1' } as never);
    await cardGone(db, 'g-game1-12', day(8, 9));
    expect((await db.puzzleCards.get('g-game1-12'))?.off).toBe('stopped');
  });

  it('from before there were cards are offered, a few a day', async () => {
    open();
    const total = OLD_PER_DAY * 2 + 1;
    await db.puzzleAttempts.bulkAdd(Array.from({ length: total }, (_, i) => attempt(`old${i}`)));
    await db.puzzleAttempts.bulkAdd([attempt('later'), attempt('later', { solved: true })]);
    expect((await oldMisses(db)).map((a) => a.puzzleId)).toHaveLength(total);
    expect(await addOldMisses(db, day(0, 15))).toBe(total);
    expect((await dueCards(db, 50, day(0, 23))).length).toBe(0);
    expect((await dueCards(db, 50, day(1, 1))).map((c) => c.id).sort()).toEqual(
      [total - 1, total - 2, total - 3, total - 4, total - 5].map((i) => `old${i}`).sort(),
    );
    expect((await dueCards(db, 50, day(2, 1))).length).toBe(OLD_PER_DAY * 2);
    expect((await dueCards(db, 50, day(3, 1))).length).toBe(total);
    expect(await oldMisses(db)).toEqual([]);
  });
});
