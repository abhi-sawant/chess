import type { Game } from '../db/schema';
import { dayLabel, isDayOnly, isRealDate } from '../import/dates';

export const QUEUE_DAYS = 30;

/** Half-moves a loss needs to be worth a review: a game left after a move or two holds no mistake to find. */
const MIN_PLIES = 10;
/** Whether a loss belongs in the To review queue, also in the Games list (gamesQuery.ts). A quick mate does. */
export const worthReview = (g: { plies?: number; termination?: Game['termination'] }) =>
  g.plies === undefined || g.plies >= MIN_PLIES || g.termination === 'checkmate';

/** The start of the queue: QUEUE_DAYS before the newest of these games. A wrong date in the future doesn't move it. */
export const queueStart = (newest: string) => new Date(Date.parse(newest) - QUEUE_DAYS * 86_400_000).toISOString();
export const countsAsNewest = (g: Pick<Game, 'playedAt' | 'partialDate'>, now = Date.now()) =>
  !g.partialDate && isRealDate(g.playedAt) && Date.parse(g.playedAt) <= now + 86_400_000;

/**
 * Losses from the last QUEUE_DAYS days (counted back from the newest game) that have no review yet and are
 * `worthReview`, newest first.
 * `reviewed` comes from the facts' own flag (db/gameFacts.ts), so no set of review ids is needed.
 */
export function reviewQueue<
  G extends Pick<Game, 'id' | 'myResult' | 'playedAt' | 'partialDate'> & {
    reviewed?: 0 | 1;
    plies?: number;
    termination?: Game['termination'];
  },
>(games: G[]): G[] {
  const losses = games.filter((g) => g.myResult === 'loss' && !g.reviewed && worthReview(g));
  if (!losses.length) return [];
  const now = Date.now();
  const newest = games.reduce((m, g) => (g.playedAt > m && countsAsNewest(g, now) ? g.playedAt : m), '');
  if (!newest) return [];
  const cutoff = queueStart(newest);
  return losses.filter((g) => g.playedAt >= cutoff).sort((a, b) => (a.playedAt < b.playedAt ? 1 : -1));
}

/** Day and month of a game; for a partial date, the part that is known. */
export const shortDate = (g: Pick<Game, 'playedAt' | 'partialDate'>) =>
  g.partialDate
    ? dayLabel(g)
    : new Date(g.playedAt).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        timeZone: isDayOnly(g.playedAt) ? 'UTC' : undefined,
      });
export const PLATFORM_LABEL: Record<string, string> = { chesscom: 'Chess.com', lichess: 'Lichess', other: 'PGN' };
/** A rating pool's site, with the username when two of your accounts played there. */
export const poolLabel = (p: { platform: string; account?: string }) =>
  p.account ? `${PLATFORM_LABEL[p.platform]} · ${p.account}` : PLATFORM_LABEL[p.platform];
