import Dexie from 'dexie';
import { db, type Platform } from '../db/schema';

/** Which games of the Lichess database the explorer counts: rating bands and speeds, as lichess names them. */

/** Lower ends of lichess's rating bands. It sorts a game by the average rating of its two players. */
const BANDS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500] as const;

/** `near`: around the user's own rating */
export const RATING_CHOICES = ['near', 'all', '0', '1200', '1600', '2000'] as const;
export type RatingChoice = (typeof RATING_CHOICES)[number];
const FIXED: Record<Exclude<RatingChoice, 'near'>, readonly number[]> = {
  all: BANDS,
  '0': [0, 1000],
  '1200': [1200, 1400],
  '1600': [1600, 1800],
  '2000': [2000, 2200, 2500],
};

export const SPEED_CHOICES = ['standard', 'bullet', 'blitz', 'rapid', 'slow', 'all'] as const;
export type SpeedChoice = (typeof SPEED_CHOICES)[number];
export const SPEED_LABEL: Record<SpeedChoice, string> = {
  standard: 'No bullet',
  bullet: 'Bullet',
  blitz: 'Blitz',
  rapid: 'Rapid',
  slow: 'Classical and daily',
  all: 'All speeds',
};
const SPEEDS: Record<SpeedChoice, string> = {
  standard: 'blitz,rapid,classical',
  bullet: 'ultraBullet,bullet',
  blitz: 'blitz',
  rapid: 'rapid',
  slow: 'classical,correspondence',
  all: 'ultraBullet,bullet,blitz,rapid,classical,correspondence',
};

export interface OwnRating {
  rating: number;
  platform: Platform;
}

/** Without a rating of the user's: the players the opening trainer's percentages come from. */
const CLUB: readonly number[] = [1200, 1400, 1600];

/**
 * The band of the rating with one on each side. Lichess ratings run higher than Chess.com's for the same player, most of
 * all at the lower end, so another site's rating gets its own band and the two above it.
 */
function bandsNear(own: OwnRating | null | undefined): readonly number[] {
  if (!own) return CLUB;
  const at = BANDS.findLastIndex((b) => b <= own.rating);
  const from = Math.min(Math.max(0, at - (own.platform === 'lichess' ? 1 : 0)), BANDS.length - 3);
  return BANDS.slice(from, from + 3);
}

export const ratingBands = (choice: RatingChoice, own?: OwnRating | null): readonly number[] =>
  choice === 'near' ? bandsNear(own) : FIXED[choice];

/** "1200–1800", "under 1200", "2000+", "All ratings" */
export function bandsText(bands: readonly number[]): string {
  const low = bands[0];
  const end = BANDS[BANDS.indexOf(bands[bands.length - 1] as (typeof BANDS)[number]) + 1] as number | undefined;
  if (!low) return end ? `under ${end}` : 'All ratings';
  return end ? `${low}–${end}` : `${low}+`;
}

export interface ExplorerGroup {
  ratings: string;
  speeds: string;
}

/** The request parameters of a choice. */
export const explorerGroup = (ratings: RatingChoice, speeds: SpeedChoice, own?: OwnRating | null): ExplorerGroup => ({
  ratings: ratingBands(ratings, own).join(','),
  speeds: SPEEDS[speeds],
});

/** The newest rating of the user's: the one from Lichess where there is one, as the explorer counts Lichess games. */
export async function ownRating(): Promise<OwnRating | null> {
  for (const platform of ['lichess', 'chesscom'] as const) {
    const g = await db.gameFacts
      .where('[platform+playedAt]')
      .between([platform, Dexie.minKey], [platform, Dexie.maxKey])
      .reverse()
      .filter((x) => x.myRating !== undefined && x.rated !== false && x.timeClass !== 'daily')
      .first();
    if (g?.myRating) return { rating: g.myRating, platform };
  }
  return null;
}
