import Dexie, { type Collection } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import type { GameFact } from './db/gameFacts';
import { db, type Game, type MyResult, type Platform, type TimeClass } from './db/schema';
import { effectiveFilter, NO_FILTER } from './gamesFilter';
import { isRealDate } from './import/dates';
import { hasWords, searchWords } from './searchText';
import { QUEUE_DAYS } from './ui/reviewQueue';

/**
 * Indexed, paged reads for the Games page and the app shell, so nothing here holds the whole library in memory.
 * Every filter runs over the slim `gameFacts` rows (compound indexes from schema v11, newest first, no sorting); only
 * the page that is shown is then loaded from `games` in full. Search looks for every word in the facts' `q` text
 * (searchText.ts), so a free-text search walks slim rows instead of deserialising every PGN.
 */
export interface GamesFilter {
  timeClass: TimeClass | 'all';
  result: MyResult | 'all';
  review: 'all' | 'reviewed' | 'unreviewed' | 'todo';
  platform: Platform | 'all';
  /** exactly this opponent, for links from a list of opponents; '' for anyone */
  opponent: string;
  search: string;
}

const lo = Dexie.minKey;
const hi = Dexie.maxKey;

type Facts = Collection<GameFact, string>;

/** Newest-first facts matching the filter, narrowed by the best index and the rest while the cursor walks. */
function matching(f: GamesFilter, cutoff?: string): Facts {
  const t = db.gameFacts;
  const { timeClass: tc, result: res, review: rv, platform: pf } = f;
  let c: Facts;
  let tcDone = false;
  let pfDone = false;
  if (rv === 'todo') {
    // unreviewed losses from the QUEUE_DAYS before the newest game
    c = t.where('[reviewed+myResult+playedAt]').between([0, 'loss', cutoff ?? hi], [0, 'loss', hi], true, true);
  } else if (rv === 'reviewed' || rv === 'unreviewed') {
    const r = rv === 'reviewed' ? 1 : 0;
    c =
      res !== 'all'
        ? t.where('[reviewed+myResult+playedAt]').between([r, res, lo], [r, res, hi])
        : t.where('[reviewed+playedAt]').between([r, lo], [r, hi]);
  } else if (pf !== 'all' && tc === 'all' && res === 'all') {
    c = t.where('[platform+playedAt]').between([pf, lo], [pf, hi]);
    pfDone = true;
  } else if (tc !== 'all' && res !== 'all') {
    c = t.where('[timeClass+myResult+playedAt]').between([tc, res, lo], [tc, res, hi]);
    tcDone = true;
  } else if (tc !== 'all') {
    c = t.where('[timeClass+playedAt]').between([tc, lo], [tc, hi]);
    tcDone = true;
  } else if (res !== 'all') {
    c = t.where('[myResult+playedAt]').between([res, lo], [res, hi]);
  } else {
    c = t.orderBy('playedAt');
  }
  c = c.reverse();
  const words = searchWords(f.search);
  const vs = f.opponent.toLowerCase();
  const wantTc = tc !== 'all' && !tcDone;
  const wantPf = pf !== 'all' && !pfDone;
  if (!wantTc && !wantPf && !vs && !words.length) return c;
  return c.filter(
    (g) =>
      (!wantTc || g.timeClass === tc) &&
      (!wantPf || g.platform === pf) &&
      (!vs || g.opponent?.toLowerCase() === vs) &&
      hasWords(g.q ?? '', words),
  );
}

async function queueCutoff(): Promise<string | undefined> {
  const newest = await db.gameFacts
    .orderBy('playedAt')
    .reverse()
    .filter((g) => !!g.myResult && !g.partialDate && isRealDate(g.playedAt))
    .first();
  return newest ? new Date(Date.parse(newest.playedAt) - QUEUE_DAYS * 86_400_000).toISOString() : undefined;
}

async function collection(asked: GamesFilter): Promise<Facts | null> {
  const f = effectiveFilter(asked);
  if (f.review !== 'todo') return matching(f);
  const cutoff = await queueCutoff();
  return cutoff ? matching(f, cutoff) : null;
}

export async function countGames(f: GamesFilter): Promise<number> {
  return (await (await collection(f))?.count()) ?? 0;
}

/** One page of full games, newest first. */
export async function pageGames(f: GamesFilter, offset: number, limit: number): Promise<Game[]> {
  const c = await collection(f);
  if (!c) return [];
  const ids = await c.offset(offset).limit(limit).primaryKeys();
  const rows = await db.games.bulkGet(ids);
  return rows.filter((g): g is Game => !!g);
}

/** Ids of every matching game, newest first: for "select all" and "review these". */
export async function allGameIds(f: GamesFilter): Promise<string[]> {
  return (await (await collection(f))?.primaryKeys()) ?? [];
}

/** Number of games in the library. undefined while loading. */
export function useGamesCount(): number | undefined {
  return useLiveQuery(() => db.games.count(), []);
}

/** Distinct opening families among the games that count as yours, read from an index (no game is loaded). */
export function useOpeningCount(): number | undefined {
  return useLiveQuery(async () => {
    const fams = new Set<string>();
    for (const r of ['win', 'loss', 'draw']) {
      const keys = await db.gameFacts.where('[myResult+opening.family]').between([r, lo], [r, hi]).uniqueKeys();
      for (const k of keys) fams.add((k as unknown as [string, string])[1]);
    }
    return fams.size;
  }, []);
}

/** Size of the "To review" queue. undefined while loading. */
export function useReviewQueueCount(): number | undefined {
  return useLiveQuery(() => countGames({ ...NO_FILTER, review: 'todo' }), []);
}
