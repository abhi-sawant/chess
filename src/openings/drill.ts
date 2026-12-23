import { Chess } from 'chess.js';
import type { OpeningDrill } from '../db/schema';
import { drillId } from './drillCard';

/**
 * Practice mode of the opening trainer. The user plays one side of a book line from the start, the app plays the
 * other; a move that isn't the line's is taken back and counted. A finished run grades the line, a spaced-repetition
 * card (`OpeningDrill`, a light SM-2, one for each side): a clean run when the line is new or due pushes the next review
 * further out, a run with mistakes brings it back. Repeating a line before it is due never moves the review away. A
 * line that is new to a side is played through once with the moves shown (`guided`), which isn't graded.
 */

export interface PracticeMove {
  san: string;
  uci: string;
  /** position after the move */
  fen: string;
}

export interface Practice {
  start: string;
  moves: PracticeMove[];
  side: 'w' | 'b';
  /** moves played so far */
  ply: number;
  /** wrong tries at the current move */
  misses: number;
  /** the current move was shown */
  shown: boolean;
  /** the last try was another move of the book (UCI): taken back, but not a mistake */
  other?: string;
  /** plies the user got wrong (a wrong try or a shown move); a restart keeps them until the line is finished */
  missed: readonly number[];
  /** every move is shown and nothing counts: the first look at a line */
  guided: boolean;
}

export function startPractice(
  sans: readonly string[],
  side: 'white' | 'black',
  { guided = false, missed = [] }: { guided?: boolean; missed?: readonly number[] } = {},
): Practice {
  const c = new Chess();
  const start = c.fen();
  const moves = sans.map((san) => {
    const m = c.move(san);
    return { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), fen: c.fen() };
  });
  return { start, moves, side: side === 'white' ? 'w' : 'b', ply: 0, misses: 0, shown: guided, missed, guided };
}

export const practiceDone = (p: Practice) => p.ply >= p.moves.length;
export const toMove = (p: Practice): 'w' | 'b' => (p.ply % 2 === 0 ? 'w' : 'b');
export const userTurn = (p: Practice) => !practiceDone(p) && toMove(p) === p.side;
export const practiceFen = (p: Practice) => (p.ply ? p.moves[p.ply - 1].fen : p.start);
/** the moves that counted as mistakes, each once */
export const errorsOf = (p: Practice) => p.missed.length;
/** what the next run of the line starts with: an unfinished run keeps its mistakes, and a look at the moves adds none */
export const carriedMisses = (p: Practice) => (practiceDone(p) && !p.guided ? [] : p.missed);
/** the user's moves in the line */
export const userMoves = (p: Practice) => p.moves.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === p.side).length;

const next = (p: Practice): Practice => ({
  ...p,
  ply: p.ply + 1,
  misses: 0,
  shown: p.guided,
  other: undefined,
});
const miss = (p: Practice) => (p.guided || p.missed.includes(p.ply) ? p.missed : [...p.missed, p.ply]);

/** The user tried `uci`. `book`: the sound book moves of this position; one of those is no mistake, just another line. */
export function tryMove(p: Practice, uci: string, book?: ReadonlySet<string>): { p: Practice; right: boolean } {
  if (!userTurn(p)) return { p, right: false };
  if (uci === p.moves[p.ply].uci) return { p: next(p), right: true };
  if (book?.has(uci)) return { p: { ...p, other: uci }, right: false };
  return { p: { ...p, misses: p.misses + 1, other: undefined, missed: miss(p) }, right: false };
}

/** The app plays the other side's move. */
export const reply = (p: Practice): Practice => (practiceDone(p) || userTurn(p) ? p : next(p));

/** Show the move to play; it counts as a mistake. */
export const showMove = (p: Practice): Practice =>
  userTurn(p) ? { ...p, shown: true, other: undefined, missed: miss(p) } : p;

// ----- spaced repetition

export type Grade = 'good' | 'hard' | 'again';
/** By the share of the user's moves that were missed: up to a quarter is hard, more means the line isn't known. */
export const gradeOf = (errors: number, moves: number): Grade =>
  errors === 0 ? 'good' : errors * 4 <= moves ? 'hard' : 'again';

/** How many of a line's moves this side plays. A side with none can't practise it. */
export const sideMoves = (sans: readonly string[], side: 'white' | 'black') =>
  side === 'white' ? Math.ceil(sans.length / 2) : Math.floor(sans.length / 2);

const DAY = 86_400_000;
/** Midnight, `days` local days after `at`: a line waiting for a day or more is due from the morning, not from the minute. */
export const dayStart = (at: Date, days = 0) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + days);
const AGAIN_MS = 10 * 60_000;
export const START_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
/** the longest wait between two reviews, in days */
const MAX_INTERVAL = 90;

/** What every review card has, for an opening line and for a puzzle (puzzles/cards.ts). */
export type ReviewCard = Pick<OpeningDrill, 'reps' | 'interval' | 'ease' | 'lapses' | 'due' | 'lastAt' | 'updatedAt'>;

/** The card after a run of the line with `errors` mistakes. */
export function schedule(
  prev: OpeningDrill | undefined,
  line: Pick<OpeningDrill, 'slug' | 'name' | 'sans' | 'side'>,
  errors: number,
  now: Date,
): OpeningDrill {
  return {
    ...prev,
    id: drillId(line.slug, line.sans, line.side),
    slug: line.slug,
    name: line.name,
    sans: [...line.sans],
    side: line.side,
    ...reviewCard(prev, gradeOf(errors, sideMoves(line.sans, line.side)), now),
  };
}

/**
 * The next review after one that went as `grade`. A run before the card is due is extra practice: it leaves the
 * schedule alone, unless it failed, which brings the review forward (once: a card already waiting for another try
 * isn't marked down again). A run with a mistake never lengthens the wait and ends the clean streak (`reps`).
 */
export function reviewCard(prev: ReviewCard | undefined, grade: Grade, now: Date): ReviewCard {
  const reps = prev?.reps ?? 0;
  const ease = prev?.ease ?? START_EASE;
  const interval = prev?.interval ?? 0;
  const at = now.toISOString();
  const { lapses, due: waiting } = prev ?? { lapses: 0, due: '' };
  if (prev && !isDue(prev, now) && (grade !== 'again' || !interval))
    return { reps: grade === 'good' ? reps : 0, interval, ease, lapses, due: waiting, lastAt: at, updatedAt: at };
  let card: Pick<ReviewCard, 'reps' | 'interval' | 'ease' | 'lapses'>;
  if (grade === 'good')
    card = {
      reps: reps + 1,
      interval: interval < 1 ? 1 : interval < 3 ? 3 : Math.min(MAX_INTERVAL, Math.round(interval * ease)),
      ease: Math.min(MAX_EASE, ease + 0.05),
      lapses: prev?.lapses ?? 0,
    };
  else if (grade === 'hard')
    card = {
      reps: 0,
      interval: Math.min(MAX_INTERVAL, Math.max(1, Math.floor(interval / 2))),
      ease: Math.max(MIN_EASE, ease - 0.15),
      lapses: prev?.lapses ?? 0,
    };
  else
    card = { reps: 0, interval: 0, ease: Math.max(MIN_EASE, ease - 0.2), lapses: (prev?.lapses ?? 0) + (prev ? 1 : 0) };
  const due = (card.interval ? dayStart(now, card.interval) : new Date(now.getTime() + AGAIN_MS)).toISOString();
  return {
    ...card,
    // a failed run before the review never puts it off
    due: prev && !isDue(prev, now) && prev.due < due ? prev.due : due,
    lastAt: at,
    updatedAt: at,
  };
}

/** The line as if it were new, and due now. */
export const resetDrill = (d: OpeningDrill, now: Date): OpeningDrill => ({
  ...d,
  reps: 0,
  interval: 0,
  ease: START_EASE,
  lapses: 0,
  due: now.toISOString(),
  updatedAt: now.toISOString(),
});

export const isDue = (d: Pick<OpeningDrill, 'due'>, now: Date) => d.due <= now.toISOString();

/** "due now", "in 10 min", "tomorrow", "in 3 days" */
export function dueLabel(d: Pick<OpeningDrill, 'due' | 'interval'>, now: Date): string {
  const due = new Date(d.due);
  const ms = due.getTime() - now.getTime();
  if (ms <= 0) return 'due now';
  if (d.interval) {
    // rounded: a day is 23 or 25 hours long when the clocks change
    const days = Math.round((dayStart(due).getTime() - dayStart(now).getTime()) / DAY);
    return days < 1 ? 'later today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  }
  if (ms < 3_600_000) return `in ${Math.max(1, Math.round(ms / 60_000))} min`;
  return `in ${Math.round(ms / 3_600_000)} h`;
}
