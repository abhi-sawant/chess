// Game dates come from PGN tags, which people and tools write wrongly ("2026.31.12", "2026.02.30", "25:61:00").
// An impossible date must never be stored: everything that sorts or subtracts dates would break on it.

/** True for an ISO date (or date and time) that exists in the calendar. `Date.parse` alone lets 30 February through. */
export function isRealDate(iso: unknown): iso is string {
  if (typeof iso !== 'string') return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso.slice(0, 10);
}

/**
 * The closest real date to an impossible one, the same on every device: without the time if only that is wrong, with
 * day and month swapped back if that makes it real, else the first of the month or of the year. undefined when not
 * even the year can be read.
 */
export function closestDate(iso: string | undefined): string | undefined {
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '') ?? [];
  if (!y) return undefined;
  return [`${y}-${m}-${d}`, `${y}-${d}-${m}`, `${y}-${m}-01`, `${y}-01-01`]
    .map((day) => `${day}T00:00:00Z`)
    .find(isRealDate);
}

/** A game with its date repaired; the same object when nothing was wrong. The id is kept, so it stays one game. */
export function withRealDate<T extends { playedAt: string }>(game: T): T {
  if (isRealDate(game.playedAt)) return game;
  return { ...game, playedAt: closestDate(game.playedAt) ?? '1970-01-01T00:00:00Z' };
}
