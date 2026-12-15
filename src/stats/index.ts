import type { Game, Platform, TimeClass, Termination } from '../db/schema';

export interface Filters {
  platform?: Platform;
  timeClass?: TimeClass;
  color?: 'white' | 'black';
  from?: string; // YYYY-MM-DD
  to?: string;
}

/** Games where one of your usernames matched, narrowed by the filters. */
export function applyFilters(games: Game[], f: Filters): Game[] {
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

export interface Summary {
  games: number;
  wins: number;
  losses: number;
  draws: number;
  winPct: number;
  first?: string;
  last?: string;
}
export function summary(games: Game[]): Summary {
  const wins = games.filter((g) => g.myResult === 'win').length;
  const losses = games.filter((g) => g.myResult === 'loss').length;
  const sorted = [...games].sort((a, b) => a.playedAt.localeCompare(b.playedAt));
  return {
    games: games.length,
    wins,
    losses,
    draws: games.length - wins - losses,
    winPct: pct(wins, games.length),
    first: sorted[0]?.playedAt.slice(0, 10),
    last: sorted[sorted.length - 1]?.playedAt.slice(0, 10),
  };
}

/** Time classes present, most-played first. Used to pick the rating chart's default. */
export function timeClassesByCount(games: Game[]): TimeClass[] {
  const m = new Map<TimeClass, number>();
  games.forEach((g) => m.set(g.timeClass, (m.get(g.timeClass) ?? 0) + 1));
  return [...m].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

export interface RatingPoint {
  date: string;
  rating: number;
}
/** Last rating of each day, for one time class (ratings of different pools are not comparable). */
export function ratingDaily(games: Game[], timeClass: TimeClass): RatingPoint[] {
  const m = new Map<string, number>();
  [...games]
    .filter((g) => g.timeClass === timeClass && g.myRating)
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt))
    .forEach((g) => m.set(g.playedAt.slice(0, 10), g.myRating!));
  return [...m].map(([date, rating]) => ({ date, rating }));
}

export interface RatingSummary {
  now: number;
  start: number;
  change: number;
  peak: number;
  belowPeak: number;
}
export function ratingSummary(series: RatingPoint[]): RatingSummary | undefined {
  if (!series.length) return undefined;
  const now = series[series.length - 1].rating;
  const peak = Math.max(...series.map((p) => p.rating));
  return { now, start: series[0].rating, change: now - series[0].rating, peak, belowPeak: now - peak };
}

export interface MonthRow {
  month: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
}
export function monthly(games: Game[]): MonthRow[] {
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
export function splits(games: Game[]): SplitRow[] {
  const mk = (label: string, group: SplitRow['group'], arr: Game[]): SplitRow => ({
    label,
    group,
    games: arr.length,
    winPct: pct(arr.filter((g) => g.myResult === 'win').length, arr.length),
  });
  const rated = games.filter((g) => g.myRating && g.oppRating);
  const gap = (g: Game) => g.oppRating! - g.myRating!;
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
export function endings(games: Game[]): EndingRow[] {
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
function tally(map: Map<string, OpeningRow>, key: string, eco: string, g: Game) {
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
export function openingTree(games: Game[]): OpeningFamily[] {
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

export function topOpenings(games: Game[], n = 12): OpeningRow[] {
  return openingTree(games)
    .slice(0, n)
    .map(({ variations: _v, ...row }) => row);
}
