import { Chess } from 'chess.js';
import type { OpeningDrill } from '../db/schema';

/**
 * Practice mode of the opening trainer. The user plays one side of a book line from the start, the app plays the
 * other; a move that isn't the line's is taken back and counted. A finished run grades the line, a spaced-repetition
 * card (`OpeningDrill`, a light SM-2): a clean run when the line is new or due pushes the next review further out, a run
 * with mistakes brings it back. Repeating a line before it is due never moves the review away.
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
  /** the current move already counted as a mistake (a wrong try or a shown move) */
  faulted: boolean;
  /** the current move was shown */
  shown: boolean;
  /** moves of the user's that counted as mistakes */
  errors: number;
}

export function startPractice(sans: readonly string[], side: 'white' | 'black'): Practice {
  const c = new Chess();
  const start = c.fen();
  const moves = sans.map((san) => {
    const m = c.move(san);
    return { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), fen: c.fen() };
  });
  return {
    start,
    moves,
    side: side === 'white' ? 'w' : 'b',
    ply: 0,
    misses: 0,
    faulted: false,
    shown: false,
    errors: 0,
  };
}

export const practiceDone = (p: Practice) => p.ply >= p.moves.length;
export const toMove = (p: Practice): 'w' | 'b' => (p.ply % 2 === 0 ? 'w' : 'b');
export const userTurn = (p: Practice) => !practiceDone(p) && toMove(p) === p.side;
export const practiceFen = (p: Practice) => (p.ply ? p.moves[p.ply - 1].fen : p.start);
/** the user's moves in the line */
export const userMoves = (p: Practice) => p.moves.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === p.side).length;

const next = (p: Practice): Practice => ({ ...p, ply: p.ply + 1, misses: 0, faulted: false, shown: false });

/** The user tried `uci`. */
export function tryMove(p: Practice, uci: string): { p: Practice; right: boolean } {
  if (!userTurn(p)) return { p, right: false };
  if (uci === p.moves[p.ply].uci) return { p: next(p), right: true };
  return {
    p: { ...p, misses: p.misses + 1, faulted: true, errors: p.errors + (p.faulted ? 0 : 1) },
    right: false,
  };
}

/** The app plays the other side's move. */
export const reply = (p: Practice): Practice => (practiceDone(p) || userTurn(p) ? p : next(p));

/** Show the move to play; it counts as a mistake. */
export const showMove = (p: Practice): Practice =>
  userTurn(p) ? { ...p, shown: true, faulted: true, errors: p.errors + (p.faulted ? 0 : 1) } : p;

// ----- spaced repetition

export type Grade = 'good' | 'hard' | 'again';
export const gradeOf = (errors: number): Grade => (errors === 0 ? 'good' : errors === 1 ? 'hard' : 'again');

const DAY = 86_400_000;
const AGAIN_MS = 10 * 60_000;
const START_EASE = 2.5;
const MIN_EASE = 1.3;
const MAX_EASE = 2.8;
/** the longest wait between two reviews, in days */
const MAX_INTERVAL = 90;

export const drillId = (slug: string, sans: readonly string[]) => `${slug}|${sans.join(' ')}`;

/**
 * The card after a run with `errors` mistakes. A run before the line is due is extra practice: it leaves the card's
 * schedule alone, unless it failed, which brings the review forward (once: a line already waiting for another try
 * isn't marked down again).
 */
export function schedule(
  prev: OpeningDrill | undefined,
  line: Pick<OpeningDrill, 'slug' | 'name' | 'sans' | 'side'>,
  errors: number,
  now: Date,
): OpeningDrill {
  const grade = gradeOf(errors);
  const reps = prev?.reps ?? 0;
  const ease = prev?.ease ?? START_EASE;
  const interval = prev?.interval ?? 0;
  const at = now.toISOString();
  if (prev && !isDue(prev, now) && (grade !== 'again' || !interval))
    return { ...prev, name: line.name, side: line.side, lastAt: at, updatedAt: at };
  let card: Pick<OpeningDrill, 'reps' | 'interval' | 'ease' | 'lapses'>;
  if (grade === 'good')
    card = {
      reps: reps + 1,
      interval: reps === 0 ? 1 : reps === 1 ? 3 : Math.min(MAX_INTERVAL, Math.round(Math.max(interval, 1) * ease)),
      ease: Math.min(MAX_EASE, ease + 0.05),
      lapses: prev?.lapses ?? 0,
    };
  else if (grade === 'hard')
    card = {
      reps,
      interval: Math.min(MAX_INTERVAL, Math.max(1, Math.round(interval * 1.2))),
      ease: Math.max(MIN_EASE, ease - 0.15),
      lapses: prev?.lapses ?? 0,
    };
  else
    card = { reps: 0, interval: 0, ease: Math.max(MIN_EASE, ease - 0.2), lapses: (prev?.lapses ?? 0) + (prev ? 1 : 0) };
  const due = new Date(now.getTime() + (card.interval ? card.interval * DAY : AGAIN_MS)).toISOString();
  return {
    id: drillId(line.slug, line.sans),
    slug: line.slug,
    name: line.name,
    sans: [...line.sans],
    side: line.side,
    ...card,
    // a failed run before the review never puts it off
    due: prev && !isDue(prev, now) && prev.due < due ? prev.due : due,
    lastAt: at,
    updatedAt: at,
  };
}

export const isDue = (d: Pick<OpeningDrill, 'due'>, now: Date) => d.due <= now.toISOString();

/** "due now", "in 3 days" */
export function dueLabel(d: Pick<OpeningDrill, 'due'>, now: Date): string {
  const ms = new Date(d.due).getTime() - now.getTime();
  if (ms <= 0) return 'due now';
  if (ms < 3_600_000) return `in ${Math.max(1, Math.round(ms / 60_000))} min`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 24) return `in ${hours} h`;
  const days = Math.round(ms / DAY);
  return `in ${days} ${days === 1 ? 'day' : 'days'}`;
}
