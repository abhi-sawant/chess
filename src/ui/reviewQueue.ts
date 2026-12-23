import type { Game } from '../db/schema';
import { isRealDate } from '../import/dates';

export const QUEUE_DAYS = 30;

/**
 * Losses from the last QUEUE_DAYS days (counted back from the newest game) that have no review yet, newest first.
 * `reviewed` comes from the facts' own flag (db/gameFacts.ts), so no set of review ids is needed.
 */
export function reviewQueue<G extends Pick<Game, 'id' | 'myResult' | 'playedAt'> & { reviewed?: 0 | 1 }>(
  games: G[],
): G[] {
  const losses = games.filter((g) => g.myResult === 'loss' && !g.reviewed);
  if (!losses.length) return [];
  const newest = games.reduce((m, g) => (g.playedAt > m && isRealDate(g.playedAt) ? g.playedAt : m), '');
  if (!newest) return [];
  const cutoff = new Date(Date.parse(newest) - QUEUE_DAYS * 86_400_000).toISOString();
  return losses.filter((g) => g.playedAt >= cutoff).sort((a, b) => (a.playedAt < b.playedAt ? 1 : -1));
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const PLATFORM_LABEL: Record<string, string> = { chesscom: 'Chess.com', lichess: 'Lichess', other: 'PGN' };
