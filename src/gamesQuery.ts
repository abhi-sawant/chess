import Dexie, { type Collection } from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { hasNotes } from './review/annotations';
import type { GameFact } from './db/gameFacts';
import {
  db,
  type Game,
  type GameMark,
  type MyResult,
  type Platform,
  type Termination,
  type TimeClass,
} from './db/schema';
import { effectiveFilter, NO_FILTER, type TROUBLE } from './gamesFilter';
import type { ReviewMethod } from './review/methods';
import { savedAccuracy } from './review/types';
import { hasWords, searchWords } from './searchText';
import { gamesWithPosition, indexStamp } from './positions/client';
import { isRatedGame, summary } from './stats';
import { dayStart, hasDate, inDays } from './stats/dates';
import { hasShape, type ShapeKey } from './stats/gameShape';
import { hasPattern, readPattern } from './stats/patterns';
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
  /** the colour you played */
  color: 'white' | 'black' | 'all';
  /** YYYY-MM-DD, days in the browser's time zone; '' for no limit */
  from: string;
  to: string;
  ending: Termination | 'all';
  /** an opening family, and the full name of one variation, as `opening` in the facts; '' for any */
  opening: string;
  variation: string;
  /** games with clock times in which a side got into time trouble (db/clockFacts.ts) */
  trouble: (typeof TROUBLE)[number] | 'all';
  /** how the game went: castling, queens, endgame */
  shape: ShapeKey | 'all';
  /** a kind of mistake you made in it, `patternFilter`; '' for any game */
  pattern: string;
  /** the games that went through this position (an EPD) in their first 15 moves; '' for any */
  position: string;
  /** `no`: casual games. A game that doesn't say counts as rated */
  rated: 'yes' | 'no' | 'all';
  /** games with a star; games with a lesson, comments, variations or drawings of yours */
  star: 'yes' | 'all';
  notes: 'yes' | 'all';
  /** whether one of your usernames played it. The statistics count only those that do */
  mine: 'yes' | 'no' | 'all';
}

const lo = Dexie.minKey;
const hi = Dexie.maxKey;

type Facts = Collection<GameFact, string>;
/** `scan`: the index can't tell the matches, so their rows are read one by one. `all`: no filter is on */
type Match = { facts: Facts; scan: boolean; all?: boolean };

/** Who was in time trouble, for `GamesFilter.trouble`; undefined when the game has no clock times or isn't yours. */
function inTrouble(g: GameFact): { me: boolean; opp: boolean } | undefined {
  if (!g.clk || !g.myColor) return undefined;
  const [me, opp] = g.myColor === 'white' ? [g.clk.w, g.clk.b] : [g.clk.b, g.clk.w];
  return { me: me.low !== undefined, opp: opp.low !== undefined };
}
const TROUBLE_TEST: Record<(typeof TROUBLE)[number], (t: { me: boolean; opp: boolean }) => boolean> = {
  me: (t) => t.me,
  opp: (t) => t.opp,
  onlyMe: (t) => t.me && !t.opp,
  onlyOpp: (t) => t.opp && !t.me,
  both: (t) => t.me && t.opp,
  neither: (t) => !t.me && !t.opp,
};

/** The tests no index helps with, only those in use. Each counts what the statistics count (`applyFilters`). */
function rowTests(f: GamesFilter): ((g: GameFact) => boolean)[] {
  const tests: ((g: GameFact) => boolean)[] = [];
  const { color, ending, opening, variation, trouble, shape, rated, mine } = f;
  if (color !== 'all') tests.push((g) => g.myColor === color);
  if (ending !== 'all') tests.push((g) => g.termination === ending);
  if (opening) tests.push((g) => g.opening.family === opening);
  if (variation) tests.push((g) => g.opening.name === variation);
  if (shape !== 'all') tests.push((g) => hasShape(g, shape));
  if (rated !== 'all') tests.push((g) => isRatedGame(g) === (rated === 'yes'));
  if (mine !== 'all') tests.push((g) => !!g.myResult === (mine === 'yes'));
  if (trouble !== 'all') {
    const test = TROUBLE_TEST[trouble];
    tests.push((g) => {
      const t = inTrouble(g);
      return !!t && test(t);
    });
  }
  if (f.from || f.to) {
    const from = dayStart(f.from);
    const end = dayStart(f.to, 1);
    tests.push((g) => hasDate(g) && inDays(g.playedAt, from, end));
  }
  return tests;
}

const annotated = new Map<string, { at: string; notes: boolean }>();
/** Games whose stored annotation has something of yours in it. Each one is read again only after it has changed. */
async function annotatedGames(): Promise<string[]> {
  const now = new Map<string, string>();
  await db.annotations.orderBy('updatedAt').eachKey((at, c) => {
    now.set(c.primaryKey, at as string);
  });
  const stale = [...now].filter(([id, at]) => annotated.get(id)?.at !== at).map(([id]) => id);
  for (let i = 0; i < stale.length; i += 50)
    for (const a of await db.annotations.bulkGet(stale.slice(i, i + 50)))
      if (a) annotated.set(a.gameId, { at: a.updatedAt, notes: hasNotes({ tree: a.tree, shapes: a.shapes ?? {} }) });
  return [...now.keys()].filter((id) => annotated.get(id)?.notes);
}

/** The games the star and notes filters leave; undefined when neither is on. */
async function markedGames({ star, notes }: GamesFilter): Promise<Set<string> | undefined> {
  if (star === 'all' && notes === 'all') return undefined;
  const marks = await db.gameMarks.toArray();
  const starred = new Set(marks.filter((m) => m.star).map((m) => m.gameId));
  if (notes === 'all') return starred;
  const noted = [...marks.filter((m) => m.note.trim()).map((m) => m.gameId), ...(await annotatedGames())];
  return new Set(star === 'all' ? noted : noted.filter((id) => starred.has(id)));
}

/** The tests of the filters that need another table than the facts. */
async function otherTests(f: GamesFilter): Promise<((g: GameFact) => boolean)[]> {
  const tests: ((g: GameFact) => boolean)[] = [];
  const marked = await markedGames(f);
  if (marked) tests.push((g) => marked.has(g.id));
  if (f.position) {
    // read here, so that a live query runs again when the index grows
    await indexStamp();
    const there = new Set(await Promise.resolve(gamesWithPosition(f.position)));
    tests.push((g) => there.has(g.id));
  }
  const pattern = readPattern(f.pattern);
  if (pattern) {
    const facts = new Map((await db.reviewFacts.toArray()).map((r) => [r.gameId, r]));
    tests.push((g) => hasPattern(pattern, g, facts.get(g.id)));
  }
  return tests;
}

/** Newest-first facts matching the filter, narrowed by the best index and the rest while the cursor walks. */
function matching(
  f: GamesFilter,
  { cutoff, more = [] }: { cutoff?: string; more?: ((g: GameFact) => boolean)[] } = {},
): Match {
  const t = db.gameFacts;
  const { timeClass: tc, result: res, review: rv, platform: pf } = f;
  // a day more on both sides: a game without a time is stored as midnight UTC, and `rowTests` looks at the day itself
  const lo = f.from ? dayStart(f.from, -1) : Dexie.minKey;
  const hi = f.to ? dayStart(f.to, 2) : Dexie.maxKey;
  let c: Facts;
  let tcDone = false;
  let pfDone = false;
  let all = false;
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
    all = !f.from && !f.to;
    c = all ? t.orderBy('playedAt') : t.where('playedAt').between(lo, hi);
  }
  c = c.reverse();
  const words = searchWords(f.search);
  const vs = f.opponent.toLowerCase();
  const wantTc = tc !== 'all' && !tcDone;
  const wantPf = pf !== 'all' && !pfDone;
  const tests = [...rowTests(f), ...more];
  if (!wantTc && !wantPf && !vs && !words.length && !tests.length) return { facts: c, scan: false, all };
  const facts = c.filter(
    (g) =>
      (!wantTc || g.timeClass === tc) &&
      (!wantPf || g.platform === pf) &&
      (!vs || g.opponent?.toLowerCase() === vs) &&
      tests.every((test) => test(g)) &&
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
  if (f.review !== 'todo') return matching(f, { more: await otherTests(f) });
  const cutoff = await queueCutoff();
  return cutoff ? matching(f, { cutoff }) : null;
}

/** How many games match. When that takes reading their rows, also their ids, so no page has to read them again. */
export async function findGames(f: GamesFilter): Promise<{ total: number; ids?: string[] }> {
  const m = await matches(f);
  if (!m) return { total: 0 };
  // every game: the table itself is counted several times faster than an index
  if (!m.scan) return { total: await (m.all ? db.gameFacts : m.facts).count() };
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

/** The stars and lessons among these games, by game id. */
export async function marksOf(games: Pick<Game, 'id'>[]): Promise<Map<string, GameMark>> {
  const marks = await db.gameMarks.bulkGet(games.map((g) => g.id));
  return new Map(marks.flatMap((m) => (m ? [[m.gameId, m] as const] : [])));
}

/** Your results against one opponent, over all your games with them (on one site). undefined without any. */
export async function headToHead(opponent: string, platform: GamesFilter['platform'] = 'all') {
  const games = await matching({ ...NO_FILTER, opponent, platform, mine: 'yes' }).facts.toArray();
  if (!games.length) return undefined;
  const as = (color: 'white' | 'black') => summary(games.filter((g) => g.myColor === color));
  return { all: summary(games), white: as('white'), black: as('black'), last: games[0] };
}

/** Whether there is one at all. Not `limit(1).count()`: that counts every match first, half a second in 50,000 games. */
const some = async (facts: Facts) => (await facts.limit(1).primaryKeys()).length > 0;

/** Whether any game counts as yours. undefined while loading. */
export function useHasOwnGames(): boolean | undefined {
  return useLiveQuery(() => some(db.gameFacts.orderBy('[myResult+playedAt]')), []);
}

/** Whether some games don't count as yours: without any, "my games" says nothing. */
export function useHasUnmatched(): boolean | undefined {
  // the index leaves out games without a result of yours
  return useLiveQuery(
    async () => (await db.gameFacts.count()) > (await db.gameFacts.orderBy('[myResult+playedAt]').count()),
    [],
  );
}

/** Whether there are games without a known time control, which get a filter of their own only then. */
export function useHasOtherClass(): boolean | undefined {
  return useLiveQuery(() => some(db.gameFacts.where('[timeClass+playedAt]').between(['other', lo], ['other', hi])), []);
}

/** The sites the library has games from. undefined while loading. */
export function usePlatforms(): Platform[] | undefined {
  return useLiveQuery(async () => {
    const all: Platform[] = ['chesscom', 'lichess', 'other'];
    const has = await Promise.all(
      all.map((p) => some(db.gameFacts.where('[platform+playedAt]').between([p, lo], [p, hi]))),
    );
    return all.filter((_, i) => has[i]);
  }, []);
}

/** Number of games in the library. undefined while loading. */
export function useGamesCount(): number | undefined {
  return useLiveQuery(() => db.games.count(), []);
}

/** Distinct opening families among the games that count as yours, read from an index (no game is loaded). */
export function useOpeningCount(): number | undefined {
  return useLiveQuery(async () => (await openingFamilies()).length, []);
}

const OWN = ['win', 'loss', 'draw'];
/**
 * Every opening family among your games, A to Z, from an index. It jumps from one family to the next: `uniqueKeys`
 * walks every game, which holds up writes for half a second in a library of 50,000.
 */
export async function openingFamilies(): Promise<string[]> {
  const all = new Set<string>();
  const read = async (r: string) => {
    for (let after: unknown = lo; ;) {
      const next = db.gameFacts.where('[myResult+opening.family]').between([r, after], [r, hi], false).limit(1);
      const [key] = (await next.keys()) as unknown as [string, string][];
      if (!key) return;
      all.add((after = key[1]));
    }
  };
  await Promise.all(OWN.map(read));
  return [...all].filter(Boolean).sort((a, b) => a.localeCompare(b));
}
/** The full names of a family's openings among your games, A to Z. */
export async function openingVariations(family: string): Promise<string[]> {
  const names = new Set<string>();
  await db.gameFacts
    .where('[myResult+opening.family]')
    .anyOf(OWN.map((r) => [r, family]))
    .each((g) => names.add(g.opening.name));
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** Size of the "To review" queue. undefined while loading. */
export function useReviewQueueCount(): number | undefined {
  return useLiveQuery(() => countGames({ ...NO_FILTER, review: 'todo' }), []);
}
