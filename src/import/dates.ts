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

/** How much of a game's date is known, when that is not the whole day: its month, only its year, or nothing. */
export type PartialDate = 'month' | 'year' | 'none';

/** The date of a game that has none. Old, so it never leads a list or counts as recent. */
const NO_DATE = '1970-01-01T00:00:00Z';

/** A PGN date (and time) as ISO text, not checked against the calendar. */
export function tagsToIso(date?: string, time?: string): string | undefined {
  if (!date || !/^\d{4}\.\d{2}\.\d{2}$/.test(date)) return undefined;
  const d = date.replace(/\./g, '-');
  return `${d}T${time && /^\d{2}:\d{2}:\d{2}$/.test(time) ? time : '00:00:00'}Z`;
}

/**
 * When a game was played, from its PGN tags: the UTC date, else the local one, else the closest real date, else the
 * start of the month or year that is known ("2023.05.??"), at noon so it is that month in every time zone.
 * `partialDate` says when it is not the whole day.
 */
export function playedAtOf(tags: Record<string, string | undefined>): { playedAt: string; partialDate?: PartialDate } {
  // "0000.00.00" also means unknown
  const dates = [tags.UTCDate, tags.Date].filter((d): d is string => !!d && /^[1-9]\d{3}/.test(d));
  const isos = dates.map((d) => tagsToIso(d, tags.UTCTime ?? tags.Time));
  const whole = isos.find(isRealDate) ?? isos.map(closestDate).find((d) => d !== undefined);
  if (whole) return { playedAt: whole };
  for (const d of dates) {
    const month = /^(\d{4})\.(0[1-9]|1[0-2])\b/.exec(d);
    if (month) return { playedAt: `${month[1]}-${month[2]}-01T12:00:00Z`, partialDate: 'month' };
  }
  if (dates.length) return { playedAt: `${dates[0].slice(0, 4)}-01-01T12:00:00Z`, partialDate: 'year' };
  return { playedAt: NO_DATE, partialDate: 'none' };
}

/**
 * True for a game whose file gives a day but no time: it is stored as midnight UTC, and that day is the same in every
 * time zone. (A game that did start in that very second is off by at most a day.)
 */
export const isDayOnly = (iso: string) => iso.endsWith('T00:00:00Z');

/** The day a game was played, for lists; only the part that is known. */
export function dayLabel(g: { playedAt: string; partialDate?: PartialDate }): string {
  if (g.partialDate === 'none') return 'No date';
  if (g.partialDate) {
    const month = g.partialDate === 'month' ? 'short' : undefined;
    return new Date(g.playedAt).toLocaleDateString(undefined, { month, year: 'numeric', timeZone: 'UTC' });
  }
  return new Date(g.playedAt).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: isDayOnly(g.playedAt) ? 'UTC' : undefined,
  });
}

/**
 * Before 3.0 a game without a full date was stored as played at the moment of the import, the only stored times with
 * milliseconds. The tags in its PGN still say what is known.
 */
const isImportTime = (iso: unknown) => typeof iso === 'string' && /\.\d{3}Z$/.test(iso);

/** A game with its date repaired; the same object when nothing was wrong. The id is kept, so it stays one game. */
export function withRealDate<T extends { playedAt: string; partialDate?: PartialDate; pgn?: string }>(game: T): T {
  if (isImportTime(game.playedAt) && game.pgn && /^\[(White|Black)\s/m.test(game.pgn)) {
    const tag = (name: string) => new RegExp(`^\\[${name}\\s+"([^"]*)"\\]`, 'm').exec(game.pgn!)?.[1];
    const found = playedAtOf({
      UTCDate: tag('UTCDate'),
      Date: tag('Date'),
      UTCTime: tag('UTCTime'),
      Time: tag('Time'),
    });
    return { ...game, ...found };
  }
  if (isRealDate(game.playedAt)) return game;
  const near = closestDate(game.playedAt);
  return near ? { ...game, playedAt: near } : { ...game, playedAt: NO_DATE, partialDate: 'none' };
}
