import { isRealDate, tagsToIso } from '../import/dates';
import { termFromHeader } from '../import/termination';
import type { Game, Termination } from './schema';

/** What the PGN and the site say about a game's rating and its end, for `GameFact` (`rated`, `ratingAfter`, `endedAt`, ...). */
export type RatingSource = Pick<Game, 'platform' | 'white' | 'black'> &
  Partial<Pick<Game, 'pgn' | 'rated' | 'myColor' | 'myRating'>>;

const tag = (pgn: string | undefined, name: string) =>
  new RegExp(`^\\[${name}\\s+"([^"]*)"\\]`, 'm').exec(pgn ?? '')?.[1];

/**
 * false for a casual game, undefined when nothing says so. The sites' own flag is stored at import; Lichess also starts
 * the Event tag with "Rated" or "Casual", which covers games imported before the flag was kept.
 */
export function isRated(g: RatingSource): boolean | undefined {
  if (g.rated !== undefined) return g.rated;
  if (g.platform !== 'lichess') return undefined;
  const word = /^(rated|casual)\b/i.exec(tag(g.pgn, 'Event') ?? '')?.[1].toLowerCase();
  return word === undefined ? undefined : word === 'rated';
}

/** Your rating after a Lichess game, from its rating-change tag. Chess.com's ratings are already from after the game. */
export function ratingAfter(g: RatingSource): number | undefined {
  if (g.platform !== 'lichess' || !g.myColor || !g.myRating) return undefined;
  const diff = tag(g.pgn, g.myColor === 'white' ? 'WhiteRatingDiff' : 'BlackRatingDiff');
  return diff && /^[+-]?\d+$/.test(diff) ? g.myRating + Number(diff) : undefined;
}

/**
 * When a correspondence game finished (ISO). It can run for weeks among newer games, and the rating changes at its end.
 * Undefined for other games, which end in the order they start, and when nothing says it.
 */
export function endedAt(g: Partial<Pick<Game, 'timeClass' | 'endedAt' | 'pgn'>>): string | undefined {
  if (g.timeClass !== 'daily') return undefined;
  if (g.endedAt) return g.endedAt;
  // some Chess.com downloads write "9:08:07 GMT+0000"
  const time = /^\d{1,2}:\d{2}:\d{2}/.exec(tag(g.pgn, 'EndTime') ?? '')?.[0].padStart(8, '0');
  const iso = tagsToIso(tag(g.pgn, 'EndDate'), time);
  return isRealDate(iso) ? iso : undefined;
}

/**
 * How the game ended. Chess.com and Lichess name every other ending, so there a decisive game that says nothing was
 * resigned. A PGN from anywhere else that says nothing is 'other': not recorded.
 */
export function endingOf(g: Pick<Game, 'platform' | 'termination'> & Partial<Pick<Game, 'pgn'>>): Termination {
  if (g.platform !== 'other' || !(g.termination === 'resignation' || g.termination === 'agreement'))
    return g.termination;
  return termFromHeader(tag(g.pgn, 'Termination') ?? '') ?? 'other';
}

/** The username you played under, as the site writes it. */
export const accountOf = (g: RatingSource): string | undefined =>
  g.myColor === 'white' ? g.white : g.myColor === 'black' ? g.black : undefined;
