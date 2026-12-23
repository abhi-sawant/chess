import type { Game } from './schema';

/** What the PGN and the site say about a game's rating, for `GameFact` (`rated`, `ratingAfter`, `account`). */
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

/** The username you played under, as the site writes it. */
export const accountOf = (g: RatingSource): string | undefined =>
  g.myColor === 'white' ? g.white : g.myColor === 'black' ? g.black : undefined;
