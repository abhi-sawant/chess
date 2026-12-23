import Dexie, { type Collection } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import type { GameFact } from './db/gameFacts';
import { db, type Game, type MyResult, type Platform, type TimeClass } from './db/schema';
import { effectiveFilter, NO_FILTER } from './gamesFilter';
import type { ReviewMethod } from './review/methods';
import { savedAccuracy } from './review/types';
import { hasWords, searchWords } from './searchText';
import { countsAsNewest, queueStart, worthReview } from './ui/reviewQueue';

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
/** `scan`: the index can't tell the matches, so their rows are read one by one */
type Match = { facts: Facts; scan: boolean };

/** Newest-first facts matching the filter, narrowed by the best index and the rest while the cursor walks. */
function matching(f: GamesFilter, cutoff?: string): Match {
  const t = db.gameFacts;
  const { timeClass: tc, result: res, review: rv, platform: pf } = f;
  let c: Facts;
  let tcDone = false;
  let pfDone = false;
  if (rv === 'todo') {
    // unreviewed losses from the QUEUE_DAYS before the newest game; no other filter applies (`effectiveFilter`)
    const losses = t
      .where('[reviewed+myResult+playedAt]')
      .between([0, 'loss', cutoff ?? hi], [0, 'loss', hi], true, true);
    return { facts: losses.reverse().filter(worthReview), scan: true };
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
  if (!wantTc && !wantPf && !vs && !words.length) return { facts: c, scan: false };
  const facts = c.filter(
    (g) =>
      (!wantTc || g.timeClass === tc) &&
      (!wantPf || g.platform === pf) &&
      (!vs || g.opponent?.toLowerCase() === vs) &&
      hasWords(g.q ?? '', words),
  );
  return { facts, scan: true };
}

/** Start of the To review queue: read from the newest of your games of each result, so no library is walked. */
async function queueCutoff(): Promise<string | undefined> {
  const now = Date.now();
  const newest = await Promise.all(
    ['win', 'loss', 'draw'].map((r) =>
      db.gameFacts
        .where('[myResult+playedAt]')
        .between([r, lo], [r, hi])
        .reverse()
        .filter((g) => countsAsNewest(g, now))
        .first(),
    ),
  );
  const dates = newest.flatMap((g) => g?.playedAt ?? []).sort();
  return dates.length ? queueStart(dates[dates.length - 1]) : undefined;
}

async function matches(asked: GamesFilter): Promise<Match | null> {
  const f = effectiveFilter(asked);
  if (f.review !== 'todo') return matching(f);
  const cutoff = await queueCutoff();
  return cutoff ? matching(f, cutoff) : null;
}

/** How many games match. When that takes reading their rows, also their ids, so no page has to read them again. */
export async function findGames(f: GamesFilter): Promise<{ total: number; ids?: string[] }> {
  const m = await matches(f);
  if (!m) return { total: 0 };
  if (!m.scan) return { total: await m.facts.count() };
  const ids = await m.facts.primaryKeys();
  return { total: ids.length, ids };
}

export const countGames = async (f: GamesFilter): Promise<number> => (await findGames(f)).total;

/** One page of full games, newest first. `ids`: every match, when `findGames` gave them. */
export async function pageGames(f: GamesFilter, offset: number, limit: number, ids?: string[]): Promise<Game[]> {
  const page =
    ids?.slice(offset, offset + limit) ??
    (await (await matches(f))?.facts.offset(offset).limit(limit).primaryKeys()) ??
    [];
  const rows = await db.games.bulkGet(page);
  return rows.filter((g): g is Game => !!g);
}

/** Ids of every matching game, newest first: for "select all" and "review these". */
export async function allGameIds(f: GamesFilter): Promise<string[]> {
  return (await (await matches(f))?.facts.primaryKeys()) ?? [];
}

/**
 * Your accuracy in these games, by game id; reviewed games of your own only. From the slim review facts, or from the
 * review itself while its fact is still being made.
 */
export async function accuraciesOf(
  games: Pick<Game, 'id' | 'myColor'>[],
  method: ReviewMethod,
): Promise<Map<string, number>> {
  const mine = games.filter((g) => g.myColor);
  const facts = await db.reviewFacts.bulkGet(mine.map((g) => g.id));
  const out = new Map<string, number>();
  const rest = mine.filter((g, i) => {
    const acc = facts[i]?.m?.[method][g.myColor === 'black' ? 'b' : 'w'].acc;
    if (acc !== undefined) out.set(g.id, acc);
    return acc === undefined;
  });
  const reviews = rest.length ? await db.reviews.bulkGet(rest.map((g) => g.id)) : [];
  rest.forEach((g, i) => {
    const r = reviews[i];
    const acc = r && savedAccuracy(r, method)?.[g.myColor === 'black' ? 'black' : 'white'];
    if (acc !== undefined) out.set(g.id, acc);
  });
  return out;
}

/** Whether any game counts as yours. undefined while loading. */
export function useHasOwnGames(): boolean | undefined {
  return useLiveQuery(async () => (await db.gameFacts.orderBy('[myResult+playedAt]').limit(1).count()) > 0, []);
}

/** Whether there are games without a known time control, which get a filter of their own only then. */
export function useHasOtherClass(): boolean | undefined {
  return useLiveQuery(
    async () =>
      (await db.gameFacts.where('[timeClass+playedAt]').between(['other', lo], ['other', hi]).limit(1).count()) > 0,
    [],
  );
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
