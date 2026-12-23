// Puzzles that were missed or needed a hint come back until they are known, on the opening trainer's schedule
// (openings/drill.ts). A puzzle comes back tomorrow at the earliest, and only so many are added to one day.
import Dexie from 'dexie';
import type { ChessDB } from '../db/schema';
import { reviewCard, type Grade } from '../openings/drill';
import type { Puzzle, PuzzleAttempt, PuzzleCard } from './types';

/** New cards go to the first day with fewer cards than this. */
export const PER_DAY = 10;
/** The same for puzzles missed before there were cards: every card comes back several times, so a few a day add up. */
export const OLD_PER_DAY = 5;
/** Old misses are added in portions of this size, the newest first. */
export const OLD_AT_ONCE = 100;
/** A card that would next wait longer than this is known: about five clean solves over a month. */
const KNOWN_DAYS = 45;
const START_EASE = 2.5;
/** due date of a card that doesn't come back */
const NEVER = '9999-12-31T00:00:00.000Z';

const dayStart = (now: Date, days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);

export const gradeOf = (a: Pick<PuzzleAttempt, 'solved' | 'hinted'>): Grade =>
  !a.solved ? 'again' : a.hinted ? 'hard' : 'good';

const newCard = (a: PuzzleAttempt, puzzle: Puzzle | undefined, due: string, now: Date): PuzzleCard => ({
  id: a.puzzleId,
  rating: a.puzzleRating,
  ...(puzzle && { puzzle }),
  reps: 0,
  interval: 1,
  ease: START_EASE,
  lapses: 0,
  due,
  lastAt: a.at,
  updatedAt: now.toISOString(),
});

/** The card after the puzzle was played again. */
export function afterAttempt(card: PuzzleCard, a: Pick<PuzzleAttempt, 'solved' | 'hinted'>, now: Date): PuzzleCard {
  const next = { ...card, ...reviewCard(card, gradeOf(a), now) };
  return next.interval > KNOWN_DAYS ? { ...next, due: NEVER, off: 'known' } : next;
}

export const stopped = (card: PuzzleCard, now: Date): PuzzleCard => ({
  ...card,
  due: NEVER,
  off: 'stopped',
  updatedAt: now.toISOString(),
});

/** The first day from tomorrow on with fewer than `perDay` cards, counted by `count(from, to)`. */
async function freeDay(
  count: (from: string, to: string) => Promise<number>,
  perDay: number,
  now: Date,
  first = 1,
): Promise<{ due: string; day: number; free: number }> {
  for (let day = first; ; day++) {
    const due = dayStart(now, day).toISOString();
    const free = perDay - (await count(due, dayStart(now, day + 1).toISOString()));
    if (free > 0) return { due, day, free };
  }
}

/**
 * After an attempt was stored, in its transaction: a puzzle with a card moves on its schedule, one that was missed or
 * needed a hint gets a card.
 */
export async function updateCard(db: ChessDB, a: PuzzleAttempt, puzzle: Puzzle | undefined, now = new Date()) {
  const card = await db.puzzleCards.get(a.puzzleId);
  if (card && !card.off) {
    await db.puzzleCards.put({ ...afterAttempt(card, a, now), ...(puzzle && { puzzle }) });
    return;
  }
  if (gradeOf(a) === 'good') return;
  // old misses waiting for weeks don't push a new one out of tomorrow
  const { due } = await freeDay(
    (from, to) =>
      db.puzzleCards
        .where('due')
        .between(from, to)
        .filter((c) => !c.old)
        .count(),
    PER_DAY,
    now,
  );
  await db.puzzleCards.put(newCard(a, puzzle, due, now));
}

/** Puts a puzzle on repeat as if it was just missed, unless it has a card: that one keeps its schedule. */
export async function addCard(db: ChessDB, id: string, rating: number, now = new Date()): Promise<void> {
  await db.transaction('rw', db.puzzleCards, async () => {
    if (await db.puzzleCards.get(id)) return;
    const miss = { puzzleId: id, puzzleRating: rating, at: now.toISOString(), solved: false, hinted: false };
    await updateCard(db, miss as PuzzleAttempt, undefined, now);
  });
}

/** The newest attempt at each puzzle that was never solved cleanly and has no card, newest first. */
export async function oldMisses(db: ChessDB): Promise<PuzzleAttempt[]> {
  const cards = new Set(await db.puzzleCards.toCollection().primaryKeys());
  const solved = new Set<string>();
  const missed = new Map<string, PuzzleAttempt>();
  await db.puzzleAttempts.orderBy('at').each((a) => {
    if (cards.has(a.puzzleId)) return;
    if (gradeOf(a) === 'good') solved.add(a.puzzleId);
    else missed.set(a.puzzleId, a);
  });
  return [...missed.values()].filter((a) => !solved.has(a.puzzleId)).sort((a, b) => b.at.localeCompare(a.at));
}

/** Puts the newest old misses on repeat, a few on each of the next days. Returns how many. */
export async function addOldMisses(db: ChessDB, now = new Date()): Promise<number> {
  return db.transaction('rw', db.puzzleCards, db.puzzleAttempts, async () => {
    const list = (await oldMisses(db)).slice(0, OLD_AT_ONCE);
    const count = (from: string, to: string) => db.puzzleCards.where('due').between(from, to).count();
    let place = { due: '', day: 0, free: 0 };
    for (const a of list) {
      if (!place.free) place = await freeDay(count, OLD_PER_DAY, now, place.day + 1);
      place.free--;
      await db.puzzleCards.put({ ...newCard(a, undefined, place.due, now), old: true });
    }
    return list.length;
  });
}

export async function stopCard(db: ChessDB, id: string, now = new Date()): Promise<void> {
  await db.transaction('rw', db.puzzleCards, async () => {
    const card = await db.puzzleCards.get(id);
    if (card) await db.puzzleCards.put(stopped(card, now));
  });
}

/** How long a card waits when its puzzle can't be made here now. */
const MISSING_DAYS = 7;

/**
 * The puzzle of a card without its line can't be found. One from a game that isn't reviewed on this device waits a
 * while: its review may still arrive, or be on another device, so the stamp stays and nothing is uploaded. Any other
 * no longer comes back.
 */
export async function cardGone(db: ChessDB, id: string, now = new Date()): Promise<void> {
  const gameId = /^g-(.+)-\d+$/.exec(id)?.[1];
  if (gameId && !((await db.games.get(gameId)) && (await db.reviews.get(gameId))))
    await db.puzzleCards.update(id, { due: dayStart(now, MISSING_DAYS).toISOString() });
  else await stopCard(db, id, now);
}

export interface CardCounts {
  /** due now */
  due: number;
  /** on repeat, due or not */
  active: number;
  /** solved often enough */
  known: number;
  /** the card that is due after the ones due now */
  next?: PuzzleCard;
}

export async function countCards(db: ChessDB, now = new Date()): Promise<CardCounts> {
  const at = now.toISOString();
  const due = db.puzzleCards.where('due');
  const [n, later, off, next] = await Promise.all([
    due.belowOrEqual(at).count(),
    db.puzzleCards.where('due').between(at, NEVER, false, false).count(),
    db.puzzleCards
      .where('due')
      .equals(NEVER)
      .filter((c) => c.off === 'known')
      .count(),
    db.puzzleCards.where('due').between(at, NEVER, false, false).first(),
  ]);
  return { due: n, active: n + later, known: off, next };
}

/** Due cards, the longest waiting first. */
export const dueCards = (db: ChessDB, limit: number, now = new Date()): Promise<PuzzleCard[]> =>
  db.puzzleCards.where('due').between(Dexie.minKey, now.toISOString(), true, true).limit(limit).toArray();
