import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Game } from '../db/schema';

/** Ids of games that have a stored engine review. undefined while loading. */
export function useReviewedIds(): Set<string> | undefined {
  return useLiveQuery(async () => new Set((await db.reviews.toCollection().primaryKeys()) as string[]), []);
}

export const QUEUE_DAYS = 30;

/** Losses from the last QUEUE_DAYS days (counted back from the newest game) that have no review yet, newest first. */
export function reviewQueue(games: Game[], reviewed: Set<string>): Game[] {
  const losses = games.filter((g) => g.myResult === 'loss' && !reviewed.has(g.id));
  if (!losses.length) return [];
  const newest = games.reduce((m, g) => (g.playedAt > m ? g.playedAt : m), '');
  const cutoff = new Date(Date.parse(newest) - QUEUE_DAYS * 86_400_000).toISOString();
  return losses.filter((g) => g.playedAt >= cutoff).sort((a, b) => b.playedAt.localeCompare(a.playedAt));
}

export const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const PLATFORM_LABEL: Record<string, string> = { chesscom: 'Chess.com', lichess: 'Lichess', other: 'PGN' };
