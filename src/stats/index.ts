import type { GameFact } from '../db/gameFacts';
import type { Platform, TimeClass, Termination } from '../db/schema';

export interface Filters {
  platform?: Platform;
  timeClass?: TimeClass;
  color?: 'white' | 'black';
  from?: string; // YYYY-MM-DD
  to?: string;
}

/** Games where one of your usernames matched, narrowed by the filters. */
export function applyFilters<G extends GameFact>(games: G[], f: Filters): G[] {
  return games.filter(
    (g) =>
      g.myResult &&
      (!f.platform || g.platform === f.platform) &&
      (!f.timeClass || g.timeClass === f.timeClass) &&
      (!f.color || g.myColor === f.color) &&
      (!f.from || g.playedAt.slice(0, 10) >= f.from) &&
      (!f.to || g.playedAt.slice(0, 10) <= f.to),
  );
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

const byTime = (a: GameFact, b: GameFact) => (a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : 0);
/** Oldest first. The facts store already reads in this order, so this is one check pass and no copy or sort. */
function chrono(games: GameFact[]): GameFact[] {
  for (let i = 1; i < games.length; i++) if (games[i - 1].playedAt > games[i].playedAt) return [...games].sort(byTime);
  return games;
}

export interface Summary {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  first?: string;
  last?: string;
}
export function summary(games: GameFact[]): Summary {
  let wins = 0;
  let losses = 0;
  let first: string | undefined;
  let last: string | undefined;
  for (const g of games) {
    if (g.myResult === 'win') wins++;
    else if (g.myResult === 'loss') losses++;
    if (first === undefined || g.playedAt < first) first = g.playedAt;
    if (last === undefined || g.playedAt > last) last = g.playedAt;
  }
  return {
    games: games.length,
    wins,
    losses,
    draws: games.length - wins - losses,
    winPct: pct(wins, games.length),
    first: first?.slice(0, 10),
    last: last?.slice(0, 10),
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
/** Last rating of each day, for one time class (ratings of different pools are not comparable). */
export function ratingDaily(games: GameFact[], timeClass: TimeClass): RatingPoint[] {
  const m = new Map<string, number>();
  for (const g of chrono(games))
    if (g.timeClass === timeClass && g.myRating) m.set(g.playedAt.slice(0, 10), g.myRating);
  return [...m].map(([date, rating]) => ({ date, rating }));
}

export interface PlatformRating {
  platform: Platform;
  series: RatingPoint[];
  /** Rated games behind the series. */
  games: number;
  summary: RatingSummary;
}
/**
 * One rating series per site for a time class, most-played site first. Chess.com, Lichess and PGN ratings are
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
  // one pass: the rated games of this time class, grouped by site (input order is kept, so a sorted input stays sorted)
  const groups = new Map<Platform, GameFact[]>();
  for (const g of games) {
    if (g.timeClass !== timeClass || !g.myRating) continue;
    const arr = groups.get(g.platform);
    if (arr) arr.push(g);
    else groups.set(g.platform, [g]);
  }
  return [...groups]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([platform, group]) => {
      const rated = chrono(group);
      const start = pre.find((g) => g.id === rated[0].id)?.myRating;
      const peak = pool.reduce(
        (a, g) => (g.platform === platform && g.timeClass === timeClass ? Math.max(a, g.myRating ?? 0) : a),
        0,
      );
      return {
        platform,
        games: rated.length,
        series: ratingDaily(rated, timeClass),
        summary: ratingSummary(rated, start, peak)!,
      };
    });
}

export interface RatingSummary {
  now: number;
  start: number;
  change: number;
  peak: number;
  belowPeak: number;
}
/**
 * Every rated game of one pool, oldest first (a peak in the middle of a day counts, unlike in the daily series).
 * `before` is your rating before the first of them; without it the change starts from the first game's own rating.
 * `poolPeak` is a peak from games the list leaves out.
 */
export function ratingSummary(rated: GameFact[], before?: number, poolPeak = 0): RatingSummary | undefined {
  if (!rated.length) return undefined;
  const now = rated[rated.length - 1].myRating!;
  const start = before ?? rated[0].myRating!;
  const peak = rated.reduce((a, g) => Math.max(a, g.myRating!), poolPeak);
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
  games.forEach((g) => {
    const k = g.playedAt.slice(0, 7);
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

export interface SplitRow {
  label: string;
  games: number;
  winPct: number;
  group: 'color' | 'opponent';
}
/** Win rates by colour and by the rating gap. `games` should carry pre-game ratings (`preGameRatings`). */
export function splits(games: GameFact[]): SplitRow[] {
  const mk = (label: string, group: SplitRow['group'], arr: GameFact[]): SplitRow => ({
    label,
    group,
    games: arr.length,
    winPct: pct(arr.filter((g) => g.myResult === 'win').length, arr.length),
  });
  const rated = games.filter((g) => g.myRating && g.oppRating);
  const gap = (g: GameFact) => g.oppRating! - g.myRating!;
  return [
    mk(
      'As White',
      'color',
      games.filter((g) => g.myColor === 'white'),
    ),
    mk(
      'As Black',
      'color',
      games.filter((g) => g.myColor === 'black'),
    ),
    mk(
      'Opponent 100+ higher',
      'opponent',
      rated.filter((g) => gap(g) >= 100),
    ),
    mk(
      'Opponent 26-99 higher',
      'opponent',
      rated.filter((g) => gap(g) > 25 && gap(g) < 100),
    ),
    mk(
      'Even (within 25)',
      'opponent',
      rated.filter((g) => Math.abs(gap(g)) <= 25),
    ),
    mk(
      'Opponent 26-99 lower',
      'opponent',
      rated.filter((g) => gap(g) < -25 && gap(g) > -100),
    ),
    mk(
      'Opponent 100+ lower',
      'opponent',
      rated.filter((g) => gap(g) <= -100),
    ),
  ];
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
  other: 'Other',
};
export interface EndingRow {
  ending: string;
  won: number;
  lost: number;
}
/** Decisive games only: "won" = how the opponent lost, "lost" = how you lost. */
export function endings(games: GameFact[]): EndingRow[] {
  const m = new Map<Termination, EndingRow>();
  games.forEach((g) => {
    if (g.myResult === 'draw') return;
    const o = m.get(g.termination) ?? { ending: TERMINATION_LABEL[g.termination], won: 0, lost: 0 };
    if (g.myResult === 'win') o.won++;
    else o.lost++;
    m.set(g.termination, o);
  });
  return [...m.values()].sort((a, b) => b.won + b.lost - (a.won + a.lost));
}

export interface OpeningRow {
  name: string;
  eco: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
}
function tally(map: Map<string, OpeningRow>, key: string, eco: string, g: GameFact) {
  const o = map.get(key) ?? { name: key, eco, games: 0, wins: 0, losses: 0, draws: 0, winPct: 0 };
  o.games++;
  if (g.myResult === 'win') o.wins++;
  else if (g.myResult === 'loss') o.losses++;
  else o.draws++;
  o.winPct = pct(o.wins, o.games);
  map.set(key, o);
}

export interface OpeningFamily extends OpeningRow {
  variations: OpeningRow[];
}
/** Families (name before the colon) with their variations, most played first. */
export function openingTree(games: GameFact[]): OpeningFamily[] {
  const fam = new Map<string, OpeningRow>();
  const vars = new Map<string, Map<string, OpeningRow>>();
  games.forEach((g) => {
    tally(fam, g.opening.family, g.opening.eco, g);
    const v = vars.get(g.opening.family) ?? new Map<string, OpeningRow>();
    tally(v, g.opening.name, g.opening.eco, g);
    vars.set(g.opening.family, v);
  });
  return [...fam.values()]
    .sort((a, b) => b.games - a.games)
    .map((f) => ({ ...f, variations: [...vars.get(f.name)!.values()].sort((a, b) => b.games - a.games) }));
}

export function topOpenings(games: GameFact[], n = 12): OpeningRow[] {
  return openingTree(games)
    .slice(0, n)
    .map(({ variations: _v, ...row }) => row);
}
