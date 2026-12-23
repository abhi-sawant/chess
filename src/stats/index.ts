import type { GameFact } from '../db/gameFacts';
import type { Platform, TimeClass, Termination } from '../db/schema';
import { dayStart, hasDate, hasDay, hasMonth, inDays, localDay, localMonth } from './dates';

export interface Filters {
  platform?: Platform;
  timeClass?: TimeClass;
  color?: 'white' | 'black';
  from?: string; // YYYY-MM-DD, a day in the browser's time zone
  to?: string;
  /** Leave casual games out. */
  rated?: boolean;
}

/** Played for rating. A source that doesn't say (a PGN file, an older import) counts as rated. */
export const isRatedGame = (g: Pick<GameFact, 'rated'>) => g.rated !== false;

/** Games where one of your usernames matched, narrowed by the filters. */
export function applyFilters<G extends GameFact>(games: G[], f: Filters): G[] {
  const from = f.from ? dayStart(f.from) : '';
  const end = f.to ? dayStart(f.to, 1) : '';
  return games.filter(
    (g) =>
      g.myResult &&
      (!f.platform || g.platform === f.platform) &&
      (!f.timeClass || g.timeClass === f.timeClass) &&
      (!f.color || g.myColor === f.color) &&
      (!f.rated || isRatedGame(g)) &&
      ((!from && !end) || (hasDate(g) && inDays(g.playedAt, from, end))),
  );
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

const byTime = (a: GameFact, b: GameFact) => (a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : 0);
/** Oldest first. The facts store already reads in this order, so this is one check pass and no copy or sort. */
export function chrono(games: GameFact[]): GameFact[] {
  for (let i = 1; i < games.length; i++) if (games[i - 1].playedAt > games[i].playedAt) return [...games].sort(byTime);
  return games;
}

type Played = Pick<GameFact, 'playedAt' | 'partialDate'>;
export interface Summary {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  /** The first and the last game with a date, for `dayLabel`. */
  first?: Played;
  last?: Played;
}
export function summary(games: GameFact[]): Summary {
  let wins = 0;
  let losses = 0;
  let first: Played | undefined;
  let last: Played | undefined;
  for (const g of games) {
    if (g.myResult === 'win') wins++;
    else if (g.myResult === 'loss') losses++;
    if (!hasDate(g)) continue;
    if (!first || g.playedAt < first.playedAt) first = g;
    if (!last || g.playedAt > last.playedAt) last = g;
  }
  return {
    games: games.length,
    wins,
    losses,
    draws: games.length - wins - losses,
    winPct: pct(wins, games.length),
    first,
    last,
  };
}

/** Time classes present, most-played first. Used to pick the rating chart's default. */
export function timeClassesByCount(games: GameFact[]): TimeClass[] {
  const m = new Map<TimeClass, number>();
  games.forEach((g) => m.set(g.timeClass, (m.get(g.timeClass) ?? 0) + 1));
  return [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

export interface RatingPoint {
  date: string;
  rating: number;
}
/** Your rating once the game was over: Lichess gives the one before it, the other sources the one after. */
export const currentRating = (g: GameFact) => g.ratingAfter ?? g.myRating;

/** A game's rating counts from its end, which for a correspondence game can be weeks after its start. */
export const ratedAt = (g: GameFact) => g.endedAt ?? g.playedAt;
/** Games that are in order of their start, in the order their ratings changed. */
export function ratingOrder(games: GameFact[]): GameFact[] {
  if (!games.some((g) => g.endedAt)) return games;
  return [...games].sort((a, b) => (ratedAt(a) < ratedAt(b) ? -1 : ratedAt(a) > ratedAt(b) ? 1 : 0));
}

/** Last rating of each day, for one time class (ratings of different pools are not comparable). */
export function ratingDaily(games: GameFact[], timeClass: TimeClass): RatingPoint[] {
  const m = new Map<string, number>();
  for (const g of ratingOrder(chrono(games)))
    if (g.timeClass === timeClass && g.myRating && hasDay(g)) m.set(localDay(ratedAt(g)), currentRating(g)!);
  return [...m].map(([date, rating]) => ({ date, rating }));
}

/** Below this many rated days a rating line is short enough to read as it is. */
const SMOOTH_MIN = 12;
const DAY = 86_400_000;
/**
 * The same days with the ups and downs averaged out: each is the mean of the days around it, near ones counting more
 * (a triangle a sixteenth of the line's length to each side, a week or more). It ends on the last day and says nothing
 * about the days after it. Undefined for a short line.
 */
export function smoothRatings(points: RatingPoint[]): RatingPoint[] | undefined {
  if (points.length < SMOOTH_MIN) return undefined;
  const at = points.map((p) => Date.parse(p.date) / DAY);
  const reach = Math.max(7, (at[at.length - 1] - at[0]) / 16);
  let from = 0;
  return points.map(({ date }, i) => {
    while (at[i] - at[from] >= reach) from++;
    let sum = 0;
    let weight = 0;
    for (let j = from; j < points.length && at[j] - at[i] < reach; j++) {
      const w = 1 - Math.abs(at[j] - at[i]) / reach;
      sum += w * points[j].rating;
      weight += w;
    }
    return { date, rating: Math.round(sum / weight) };
  });
}

/** Two accounts on one site have a rating each, so a rating belongs to a site and an account. */
export const accountKey = (g: GameFact) => `${g.platform}|${g.account?.toLowerCase() ?? ''}`;

/** Sites on which more than one of your accounts played these games: only there does an account need naming. */
export function sharedSites(games: GameFact[]): Set<Platform> {
  const seen = new Map<Platform, string>();
  const shared = new Set<Platform>();
  for (const g of games) {
    const k = accountKey(g);
    if ((seen.get(g.platform) ?? k) !== k) shared.add(g.platform);
    seen.set(g.platform, k);
  }
  return shared;
}

export interface PlatformRating {
  platform: Platform;
  /** The username, when more than one account played on this site. */
  account?: string;
  series: RatingPoint[];
  /** Rated games behind the series. */
  games: number;
  summary: RatingSummary;
}
/**
 * One rating series per site and account for a time class, most-played first. Casual games are left out. Chess.com, Lichess and PGN ratings are
 * different pools (Glicko variants, different populations), so they are never merged into one line. `pre` is the same
 * games with their pre-game ratings (`preGameRatings`), so the change counts from before the first game in view.
 * `pool` is the same games in both colours: a rating belongs to no colour, so a colour filter must not hide the peak.
 */
export function ratingByPlatform(
  games: GameFact[],
  timeClass: TimeClass,
  pre: GameFact[] = [],
  pool: GameFact[] = games,
): PlatformRating[] {
  // one pass: the rated games of this time class, grouped by account (input order is kept, so a sorted input stays sorted)
  const groups = new Map<string, GameFact[]>();
  for (const g of games) {
    if (g.timeClass !== timeClass || !g.myRating || !isRatedGame(g)) continue;
    const k = accountKey(g);
    const arr = groups.get(k);
    if (arr) arr.push(g);
    else groups.set(k, [g]);
  }
  const shared = sharedSites([...groups.values()].map((group) => group[0]));
  return [...groups]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([key, group]) => {
      const rated = ratingOrder(chrono(group));
      const start = pre.find((g) => g.id === rated[0].id)?.myRating;
      const peak = pool.reduce(
        (a, g) =>
          g.timeClass === timeClass && isRatedGame(g) && accountKey(g) === key ? Math.max(a, currentRating(g) ?? 0) : a,
        0,
      );
      const { platform, account } = rated[rated.length - 1];
      return {
        platform,
        account: shared.has(platform) ? account : undefined,
        games: rated.length,
        series: ratingDaily(rated, timeClass),
        summary: ratingSummary(rated, start, peak)!,
      };
    });
}

export interface CurrentRating {
  timeClass: TimeClass;
  rating: number;
  platform: Platform;
  account?: string;
}
/** Your newest rating per time control, most played first: that of the site and account with the most games in it. */
export function currentRatings(games: GameFact[]): CurrentRating[] {
  const pools = new Map<string, { n: number; last: GameFact }>();
  for (const g of games) {
    if (!g.myRating || !isRatedGame(g)) continue;
    const k = `${accountKey(g)}|${g.timeClass}`;
    const p = pools.get(k);
    if (!p) pools.set(k, { n: 1, last: g });
    else {
      p.n++;
      if (ratedAt(g) >= ratedAt(p.last)) p.last = g;
    }
  }
  const all = [...pools.values()];
  const shared = sharedSites(all.map((p) => p.last));
  const top = new Map<TimeClass, { total: number; n: number; last: GameFact }>();
  for (const { n, last } of all) {
    const t = top.get(last.timeClass);
    if (!t || n > t.n) top.set(last.timeClass, { total: (t?.total ?? 0) + n, n, last });
    else t.total += n;
  }
  return [...top.values()]
    .sort((a, b) => b.total - a.total)
    .map(({ last: g }) => ({
      timeClass: g.timeClass,
      rating: currentRating(g)!,
      platform: g.platform,
      account: shared.has(g.platform) ? g.account : undefined,
    }));
}

export interface RatingSummary {
  now: number;
  start: number;
  change: number;
  peak: number;
  belowPeak: number;
}
/**
 * Every rated game of one pool with your rating after each, oldest first (a peak in the middle of a day counts, unlike
 * in the daily series).
 * `before` is your rating before the first of them; without it the change starts from the first game's own rating.
 * `poolPeak` is a peak from games the list leaves out.
 */
export function ratingSummary(rated: GameFact[], before?: number, poolPeak = 0): RatingSummary | undefined {
  if (!rated.length) return undefined;
  const now = currentRating(rated[rated.length - 1])!;
  const start = before ?? rated[0].myRating!;
  const peak = rated.reduce((a, g) => Math.max(a, currentRating(g)!), poolPeak);
  return { now, start, change: now - start, peak, belowPeak: now - peak };
}

export interface MonthRow {
  month: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}
export function monthly(games: GameFact[]): MonthRow[] {
  const m = new Map<string, MonthRow>();
  games.filter(hasMonth).forEach((g) => {
    const k = localMonth(g.playedAt);
    const o = m.get(k) ?? { month: k, games: 0, wins: 0, draws: 0, losses: 0 };
    o.games++;
    if (g.myResult === 'win') o.wins++;
    else if (g.myResult === 'loss') o.losses++;
    else o.draws++;
    m.set(k, o);
  });
  const keys = [...m.keys()].sort();
  if (!keys.length) return [];
  let [y, mo] = keys[0].split('-').map(Number);
  const [ey, em] = keys[keys.length - 1].split('-').map(Number);
  const out: MonthRow[] = [];
  while (y < ey || (y === ey && mo <= em)) {
    const k = `${y}-${String(mo).padStart(2, '0')}`;
    out.push(m.get(k) ?? { month: k, games: 0, wins: 0, draws: 0, losses: 0 });
    if (++mo > 12) {
      mo = 1;
      y++;
    }
  }
  return out;
}

export const TERMINATION_LABEL: Record<Termination, string> = {
  resignation: 'Resignation',
  checkmate: 'Checkmate',
  timeout: 'Out of time',
  abandoned: 'Abandoned',
  repetition: 'Repetition',
  stalemate: 'Stalemate',
  agreement: 'Agreement',
  insufficient: 'Insufficient material',
  fifty: '50-move rule',
  other: 'Not recorded',
};
export interface EndingRow {
  key: Termination;
  ending: string;
  won: number;
  lost: number;
  drawn: number;
}
/** "won" = how the opponent lost, "lost" = how you lost, "drawn" = how the draws came about. */
export function endings(games: GameFact[]): EndingRow[] {
  const m = new Map<Termination, EndingRow>();
  games.forEach((g) => {
    const o = m.get(g.termination) ?? {
      key: g.termination,
      ending: TERMINATION_LABEL[g.termination],
      won: 0,
      lost: 0,
      drawn: 0,
    };
    if (g.myResult === 'win') o.won++;
    else if (g.myResult === 'loss') o.lost++;
    else o.drawn++;
    m.set(g.termination, o);
  });
  const n = (r: EndingRow) => r.won + r.lost + r.drawn;
  return [...m.values()].sort((a, b) => n(b) - n(a));
}

export interface OpeningRow {
  name: string;
  /** The most common code: a family spans many, and a name some. */
  eco: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  /** Score in percent, a draw counting half. */
  scorePct: number;
}
interface Tally extends OpeningRow {
  ecos: Map<string, number>;
}
function tally(map: Map<string, Tally>, key: string, g: GameFact) {
  const o = map.get(key) ?? {
    name: key,
    eco: '',
    games: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    winPct: 0,
    scorePct: 0,
    ecos: new Map<string, number>(),
  };
  o.games++;
  o.ecos.set(g.opening.eco, (o.ecos.get(g.opening.eco) ?? 0) + 1);
  if (g.myResult === 'win') o.wins++;
  else if (g.myResult === 'loss') o.losses++;
  else o.draws++;
  o.winPct = pct(o.wins, o.games);
  o.scorePct = pct(o.wins + o.draws / 2, o.games);
  map.set(key, o);
}

export interface OpeningFamily extends OpeningRow {
  variations: OpeningRow[];
}
/** Families (name before the colon) with their variations, most played first. */
export function openingTree(games: GameFact[]): OpeningFamily[] {
  const fam = new Map<string, Tally>();
  const vars = new Map<string, Map<string, Tally>>();
  games.forEach((g) => {
    tally(fam, g.opening.family, g);
    const v = vars.get(g.opening.family) ?? new Map<string, Tally>();
    tally(v, g.opening.name, g);
    vars.set(g.opening.family, v);
  });
  const rows = (m: Map<string, Tally>): OpeningRow[] =>
    [...m.values()]
      .sort((a, b) => b.games - a.games)
      .map(({ ecos, ...o }) => ({ ...o, eco: [...ecos].reduce((a, b) => (b[1] > a[1] ? b : a))[0] }));
  return rows(fam).map((f) => ({ ...f, variations: rows(vars.get(f.name)!) }));
}

export function topOpenings(games: GameFact[], n = 12): OpeningRow[] {
  return openingTree(games)
    .slice(0, n)
    .map(({ variations: _v, ...row }) => row);
}
