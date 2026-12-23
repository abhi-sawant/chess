// The puzzle rating from one attempt to the next, and rebuilt when attempts from several devices come together.
import { DEFAULT_GLICKO, ratePuzzle } from './glicko';
import type { Glicko, PuzzleAttempt } from './types';

const DAY = 86_400_000;
/** A break shorter than this changes nothing. */
const BREAK_DAYS = 14;
/** RD grows from 60 to 110 (a rating shown with "?") in a year without rated puzzles. */
const RD_PER_DAY = (110 ** 2 - 60 ** 2) / 365;
/** ... and no further: old results still say something. */
const BREAK_MAX_RD = 200;
/** What most puzzles have; attempts saved before 3.0 don't say. */
const USUAL_RD = 80;

/** After a long break the rating is less certain, so the next results move it more. */
export function afterBreak(p: Glicko, lastAt: string | undefined, at: string): Glicko {
  const days = lastAt ? (Date.parse(at) - Date.parse(lastAt)) / DAY : 0;
  if (!(days >= BREAK_DAYS)) return p;
  return { ...p, rd: Math.max(p.rd, Math.min(BREAK_MAX_RD, Math.sqrt(p.rd ** 2 + RD_PER_DAY * days))) };
}

type Rated = Pick<PuzzleAttempt, 'at' | 'puzzleRating' | 'puzzleRd' | 'solved' | 'hinted' | 'weight'>;

export const rateAttempt = (p: Glicko, a: Rated, lastAt?: string): Glicko =>
  ratePuzzle(
    afterBreak(p, lastAt, a.at),
    { rating: a.puzzleRating, rd: a.puzzleRd ?? USUAL_RD },
    a.solved && !a.hinted,
    a.weight,
  );

/**
 * The rating after all rated attempts, also when two devices solved puzzles without seeing each other's: from the
 * last attempt whose saved state counts every attempt before it, the later ones are replayed in time order. Every
 * device gets the same answer. undefined: the attempts already follow each other, so the stored rating stands.
 */
export function mergedRating(attempts: PuzzleAttempt[]): Glicko | undefined {
  const all = attempts
    .filter((a) => a.ratingBefore !== undefined && a.ratingAfter !== undefined)
    .sort((a, b) => a.at.localeCompare(b.at) || a.puzzleId.localeCompare(b.puzzleId));
  if (!all.length) return undefined;
  let start = all.length;
  while (start > 0 && all[start - 1].glicko?.games !== start) start--;
  let follows = true;
  for (let i = Math.max(1, start); i < all.length; i++)
    if (Math.abs(all[i].ratingBefore! - all[i - 1].ratingAfter!) > 1) follows = false;
  if (follows) return all[all.length - 1].glicko;
  let p = start ? all[start - 1].glicko! : { ...DEFAULT_GLICKO, rating: all[0].ratingBefore! };
  for (let i = start; i < all.length; i++) p = rateAttempt(p, all[i], all[i - 1]?.at);
  return p;
}

// ---- where to start

/** A rating from the user's own games. */
export interface GameRating {
  platform: string;
  timeClass: string;
  rating: number;
}

/**
 * A puzzle rating to start from. Lichess game ratings are close to its puzzle ratings; Chess.com's run lower, the more
 * so the lower they are. Rough on purpose: the first puzzles correct it quickly.
 */
export function suggestedStart(r: GameRating): number {
  const up = r.platform === 'chesscom' ? Math.max(0, Math.min(350, (2200 - r.rating) * 0.25)) : 0;
  return Math.max(600, Math.min(2600, Math.round((r.rating + up) / 50) * 50));
}

/** Less uncertain than the plain default, so the level that was picked counts for something. */
export const startAt = (rating: number): Glicko => ({ ...DEFAULT_GLICKO, rating, rd: 350 });
/** Nothing solved and no level picked yet. */
export const canPickStart = (g: Glicko) => g.games === 0 && g.rd >= DEFAULT_GLICKO.rd;
