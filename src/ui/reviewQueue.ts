import type { Game } from '../db/schema';
import { dayLabel, isDayOnly, isRealDate } from '../import/dates';

export const QUEUE_DAYS = 30;

/**
 * Losses from the last QUEUE_DAYS days (counted back from the newest game) that have no review yet, newest first.
 * `reviewed` comes from the facts' own flag (db/gameFacts.ts), so no set of review ids is needed.
 */
export function reviewQueue<
  G extends Pick<Game, 'id' | 'myResult' | 'playedAt' | 'partialDate'> & { reviewed?: 0 | 1 },
>(games: G[]): G[] {
  const losses = games.filter((g) => g.myResult === 'loss' && !g.reviewed);
  if (!losses.length) return [];
  const newest = games.reduce(
    (m, g) => (g.playedAt > m && !g.partialDate && isRealDate(g.playedAt) ? g.playedAt : m),
    '',
  );
  if (!newest) return [];
  const cutoff = new Date(Date.parse(newest) - QUEUE_DAYS * 86_400_000).toISOString();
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
/** Day, month and year together, in local time (`dayLabel` for a game, whose date may be partial). */
export const fullDate = (iso: string) => dayLabel({ playedAt: iso });
export const PLATFORM_LABEL: Record<string, string> = { chesscom: 'Chess.com', lichess: 'Lichess', other: 'PGN' };
/** A rating pool's site, with the username when two of your accounts played there. */
export const poolLabel = (p: { platform: string; account?: string }) =>
  p.account ? `${PLATFORM_LABEL[p.platform]} · ${p.account}` : PLATFORM_LABEL[p.platform];
