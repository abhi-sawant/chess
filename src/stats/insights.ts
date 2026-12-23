import type { GameFact } from '../db/gameFacts';
import type { Platform, TimeClass } from '../db/schema';
import { hasDay, hasMonth, hasTime, localMonth, weekday } from './dates';
import { accountKey, isRatedGame, ratingOrder, sharedSites } from './index';

/**
 * Stats for the Insights page, pure functions over the facts (a `Game` fits too). Everything here works with the
 * score (a win is 1, a draw half), and with the score the rating gap predicted (the Elo expectation of each game), so a
 * result is always read against how strong the opponents were. Ratings of different sites and time controls are
 * different pools: the expected score of a game only uses that game's two ratings, so it can be summed across pools,
 * but a performance rating can't, so it is given per pool (`performanceByPool`).
 */

/**
 * A stat that is worked out once per list of games. The cards of a tab and the findings read the same ones, and coming
 * back to a tab must not freeze a large library again.
 */
function perList<G extends GameFact, R>(stat: (games: G[]) => R): (games: G[]) => R {
  const done = new WeakMap<G[], R>();
  return (games) => {
    let r = done.get(games);
    if (r === undefined) done.set(games, (r = stat(games)));
    return r;
  };
}

/** Below this many games a percentage is shown as "few games" and never ranked or turned into a finding. */
export const MIN_GAMES = 10;

export const points = (g: Pick<GameFact, 'myResult'>) => (g.myResult === 'win' ? 1 : g.myResult === 'draw' ? 0.5 : 0);

/** Elo expected score of a player rated `my` against `opp`. */
export const expectedScore = (my: number, opp: number) => 1 / (1 + 10 ** ((opp - my) / 400));

/** Both ratings are known and the game was played for them: only then do they predict anything. */
const rated = (g: GameFact) => !!g.myRating && !!g.oppRating && isRatedGame(g);

const byTime = (a: GameFact, b: GameFact) => (a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : 0);
function chrono(games: GameFact[]): GameFact[] {
  for (let i = 1; i < games.length; i++) if (games[i - 1].playedAt > games[i].playedAt) return [...games].sort(byTime);
  return games;
}

/**
 * The facts with the ratings both players had before each game, which is what an expectation needs. Chess.com gives
 * the ratings after the game, so the result is already in them: a win shows a smaller gap than the players had. For
 * Chess.com, your rating before a game is your rating after your previous game in the same pool (site, account and
 * time control), and the opponent's is moved back by the same change (Glicko moves both by about as much), but never by more
 * than a settled player's rating moves: yours can jump 50 points while it is still settling, theirs doesn't. The first
 * game of each pool has no rating before it and counts as unrated. Lichess and PGN ratings are already from before the
 * game and are kept. "Previous" is by when the games ended (`ratingOrder`). Pass every game of yours, oldest first, then
 * filter: the previous game must be there.
 */
const MAX_GAME_CHANGE = 100;
/** Most points the opponent's rating is moved back: nearly every game between settled players changes both by 5-9. */
const MAX_OPP_CHANGE = 10;
export function preGameRatings(games: GameFact[]): GameFact[] {
  const last = new Map<string, number>();
  const previous = new Map<GameFact, number>();
  const sorted = chrono(games);
  for (const g of ratingOrder(sorted)) {
    if (g.platform !== 'chesscom' || !g.myResult || !g.myRating) continue;
    const pool = `${accountKey(g)}|${g.timeClass}`;
    const before = last.get(pool);
    if (before !== undefined) previous.set(g, before);
    last.set(pool, g.myRating);
  }
  return sorted.map((g) => {
    if (g.platform !== 'chesscom' || !g.myResult) return g;
    const before = previous.get(g);
    // a casual game changes no rating, so its ratings are the ones both had before it
    if (!g.myRating || !isRatedGame(g)) return g;
    // no earlier game, or a jump no single game makes (games missing in between)
    if (before === undefined || Math.abs(g.myRating - before) > MAX_GAME_CHANGE)
      return { ...g, myRating: undefined, oppRating: undefined };
    const change = g.myRating - before;
    const oppChange = Math.max(-MAX_OPP_CHANGE, Math.min(MAX_OPP_CHANGE, change));
    return { ...g, myRating: before, oppRating: g.oppRating && g.oppRating + oppChange };
  });
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The 95% range of a percentage measured over `n` games, in whole percent. Wilson's interval: unlike "give or take", it
 * stays wide next to 0% and 100%, where ten wins out of ten still leave a true score of 72% possible.
 */
export function likelyRange(pct: number, n: number): [from: number, to: number] {
  if (!n) return [0, 100];
  const p = pct / 100;
  const zz = 1.96 ** 2;
  const mid = (p + zz / (2 * n)) / (1 + zz / n);
  const half = (1.96 * Math.sqrt((p * (1 - p)) / n + zz / (4 * n * n))) / (1 + zz / n);
  return [Math.round(Math.max(0, mid - half) * 100), Math.round(Math.min(1, mid + half) * 100)];
}

export interface ScoreRow {
  key: string;
  label: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** Score in percent (draws count half). */
  pct: number;
  /** Rated games, the ones the expectation is worked out over. */
  ratedGames: number;
  /** Score the rating gaps predicted, in percent, over the rated games; undefined with no rated game. */
  expPct?: number;
  /** pct minus expPct over the rated games only: above 0 is better than the ratings predicted. */
  diff?: number;
}

/**
 * Whether `diff` speaks for the whole group: it is worked out over the rated games only, so with many unrated ones it
 * can point the other way than the score beside it.
 */
export const mostlyRated = (r: ScoreRow) => r.diff !== undefined && r.ratedGames * 2 > r.games;

/** Tally of any group of games. */
export function scoreRow(key: string, label: string, games: GameFact[]): ScoreRow {
  let wins = 0;
  let draws = 0;
  let pts = 0;
  let rGames = 0;
  let rPts = 0;
  let rExp = 0;
  for (const g of games) {
    const p = points(g);
    pts += p;
    if (p === 1) wins++;
    else if (p === 0.5) draws++;
    if (rated(g)) {
      rGames++;
      rPts += p;
      rExp += expectedScore(g.myRating!, g.oppRating!);
    }
  }
  const n = games.length;
  return {
    key,
    label,
    games: n,
    wins,
    draws,
    losses: n - wins - draws,
    pct: n ? round1((pts / n) * 100) : 0,
    ratedGames: rGames,
    expPct: rGames ? round1((rExp / rGames) * 100) : undefined,
    diff: rGames ? round1(((rPts - rExp) / rGames) * 100) : undefined,
  };
}

/** Groups games by a key and tallies each group, in `order` (keys missing from it are left out). */
export function groupScores(
  games: GameFact[],
  keyOf: (g: GameFact) => string | undefined,
  order: readonly (readonly [key: string, label: string])[],
): ScoreRow[] {
  const m = new Map<string, GameFact[]>();
  for (const g of games) {
    const k = keyOf(g);
    if (k === undefined) continue;
    const arr = m.get(k);
    if (arr) arr.push(g);
    else m.set(k, [g]);
  }
  return order.map(([k, label]) => scoreRow(k, label, m.get(k) ?? []));
}

/* ---------------- overall ---------------- */

export interface Overall {
  score: ScoreRow;
  /** Points above (or below) what the ratings predicted, summed over the rated games. */
  pointsVsExpected?: number;
}
export function overall(games: GameFact[]): Overall {
  const score = scoreRow('all', 'All games', games);
  return {
    score,
    pointsVsExpected: score.diff === undefined ? undefined : round1((score.diff / 100) * score.ratedGames),
  };
}

/**
 * The rating at which the expected score over these games equals the score made (the "true" performance rating,
 * as FIDE defines it, solved instead of read from a table). Kept within 800 of the average opponent, which is
 * where a 100% or 0% score lands.
 */
export function performanceRating(games: GameFact[]): number | undefined {
  const r = games.filter(rated);
  if (!r.length) return undefined;
  // games per opponent rating: the sum below runs 40 times, and a large library has few different ratings
  const opp = new Map<number, number>();
  for (const g of r) opp.set(g.oppRating!, (opp.get(g.oppRating!) ?? 0) + 1);
  const avg = r.reduce((a, g) => a + g.oppRating!, 0) / r.length;
  const score = r.reduce((a, g) => a + points(g), 0);
  let lo = avg - 800;
  let hi = avg + 800;
  const exp = (R: number) => [...opp].reduce((a, [o, n]) => a + n * expectedScore(R, o), 0);
  if (exp(lo) >= score) return Math.round(lo);
  if (exp(hi) <= score) return Math.round(hi);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (exp(mid) < score) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

export interface PoolPerformance {
  platform: Platform;
  /** The username, when more than one account played on this site. */
  account?: string;
  timeClass: TimeClass;
  games: number;
  performance: number;
  /** Your average rating in these games. */
  rating: number;
  avgOpp: number;
}
/** Performance rating per site, account and time control (one rating pool each), most played first. */
export function performanceByPool(games: GameFact[]): PoolPerformance[] {
  const m = new Map<string, GameFact[]>();
  for (const g of games) {
    if (!rated(g)) continue;
    const k = `${accountKey(g)}|${g.timeClass}`;
    const arr = m.get(k);
    if (arr) arr.push(g);
    else m.set(k, [g]);
  }
  const shared = sharedSites([...m.values()].map((arr) => arr[0]));
  return [...m.values()]
    .map((arr) => ({
      platform: arr[0].platform,
      account: shared.has(arr[0].platform) ? arr[arr.length - 1].account : undefined,
      timeClass: arr[0].timeClass,
      games: arr.length,
      performance: performanceRating(arr)!,
      rating: Math.round(arr.reduce((a, g) => a + g.myRating!, 0) / arr.length),
      avgOpp: Math.round(arr.reduce((a, g) => a + g.oppRating!, 0) / arr.length),
    }))
    .sort((a, b) => b.games - a.games);
}

/* ---------------- opponents' strength ---------------- */

export const GAP_BUCKETS = [
  ['-200', '200+ lower'],
  ['-100', '100–199 lower'],
  ['-25', '26–99 lower'],
  ['0', 'Within 25'],
  ['25', '26–99 higher'],
  ['100', '100–199 higher'],
  ['200', '200+ higher'],
] as const;
function gapKey(g: GameFact): string | undefined {
  if (!rated(g)) return undefined;
  const d = g.oppRating! - g.myRating!;
  if (d <= -200) return '-200';
  if (d <= -100) return '-100';
  if (d < -25) return '-25';
  if (d <= 25) return '0';
  if (d < 100) return '25';
  if (d < 200) return '100';
  return '200';
}
/** Score with each colour. */
export function byColor(games: GameFact[]): ScoreRow[] {
  return groupScores(games, (g) => g.myColor, [
    ['white', 'As White'],
    ['black', 'As Black'],
  ]);
}

/** Score against expectation by the opponent's rating compared with yours. */
export function byRatingGap(games: GameFact[]): ScoreRow[] {
  return groupScores(games, gapKey, GAP_BUCKETS);
}

export interface Upset {
  game: GameFact;
  /** Opponent's rating minus yours. */
  gap: number;
}
/** Rating points under which two players count as level, as in the "Within 25" group. */
const LEVEL = 25;
/** Wins against the highest-rated opponents (relative to you) and losses to the lowest, biggest gap first. */
export function upsets(games: GameFact[], n = 5): { wins: Upset[]; losses: Upset[] } {
  const r = games.filter(rated).map((g) => ({ game: g, gap: g.oppRating! - g.myRating! }));
  return {
    wins: r
      .filter((u) => u.game.myResult === 'win' && u.gap > LEVEL)
      .sort((a, b) => b.gap - a.gap)
      .slice(0, n),
    losses: r
      .filter((u) => u.game.myResult === 'loss' && u.gap < -LEVEL)
      .sort((a, b) => a.gap - b.gap)
      .slice(0, n),
  };
}

/* ---------------- streaks ---------------- */

export interface Streaks {
  longestWin: number;
  longestLoss: number;
  longestUnbeaten: number;
  /** The run the newest game is part of. */
  current?: { result: 'win' | 'loss' | 'draw'; length: number };
}
export function streaks(games: GameFact[]): Streaks {
  let win = 0;
  let loss = 0;
  let unbeaten = 0;
  const s: Streaks = { longestWin: 0, longestLoss: 0, longestUnbeaten: 0 };
  let cur: Streaks['current'];
  for (const g of chrono(games)) {
    const r = g.myResult;
    if (!r) continue;
    win = r === 'win' ? win + 1 : 0;
    loss = r === 'loss' ? loss + 1 : 0;
    unbeaten = r === 'loss' ? 0 : unbeaten + 1;
    s.longestWin = Math.max(s.longestWin, win);
    s.longestLoss = Math.max(s.longestLoss, loss);
    s.longestUnbeaten = Math.max(s.longestUnbeaten, unbeaten);
    cur = cur && cur.result === r ? { result: r, length: cur.length + 1 } : { result: r, length: 1 };
  }
  s.current = cur;
  return s;
}

/* ---------------- sessions and tilt ---------------- */

/** Most minutes from one game's start to the next one's for both to count as one sitting, by the first's time control. */
const SESSION_GAP_MIN: Record<TimeClass, number> = {
  bullet: 20,
  blitz: 35,
  rapid: 80,
  classical: 200,
  daily: 0,
  other: 45,
};

/** Games played in one sitting, oldest first. Daily (correspondence) games are never part of one. */
export function sessions(games: GameFact[]): GameFact[][] {
  const out: GameFact[][] = [];
  let cur: GameFact[] = [];
  let lastAt = 0;
  let lastClass: TimeClass = 'other';
  for (const g of chrono(games)) {
    if (g.timeClass === 'daily' || !g.myResult || !hasTime(g)) continue;
    const at = Date.parse(g.playedAt);
    if (cur.length && at - lastAt <= SESSION_GAP_MIN[lastClass] * 60_000) cur.push(g);
    else {
      if (cur.length) out.push(cur);
      cur = [g];
    }
    lastAt = at;
    lastClass = g.timeClass;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** A game's place in its sitting. */
export interface Sitting {
  id: number;
  /** 0 for the first game */
  index: number;
  /** games in the sitting */
  size: number;
  /** result of the game before it in the sitting */
  prev?: 'win' | 'draw' | 'loss';
  /** losses in a row right before it in the sitting */
  lossesBefore: number;
}
export type InsightGame = GameFact & { sit?: Sitting };

/**
 * The facts with each game's place in its sitting. Pass every game of yours, then filter: worked out over filtered
 * games, "after a loss" would skip the games the filter left out.
 */
export function withSittings(games: GameFact[]): InsightGame[] {
  const at = new Map<GameFact, Sitting>();
  sessions(games).forEach((s, id) => {
    let lossesBefore = 0;
    s.forEach((g, index) => {
      at.set(g, { id, index, size: s.length, prev: s[index - 1]?.myResult, lossesBefore });
      lossesBefore = g.myResult === 'loss' ? lossesBefore + 1 : 0;
    });
  });
  return games.map((g) => ({ ...g, sit: at.get(g) }));
}

export interface SessionStats {
  /** Sittings with at least one of the games. */
  sessions: number;
  /** Sessions of more than one game. */
  multi: number;
  /** Games per sitting, counting the ones a filter left out. */
  avgGames: number;
  /** Score by the game's place in its session: 1st, 2nd, 3rd, 4th, 5th+. */
  byIndex: ScoreRow[];
  /** Score of the next game in the same session after a win, a draw, a loss and two or more losses in a row ('loss2'). */
  after: ScoreRow[];
  /** Score in sessions by their length. */
  byLength: ScoreRow[];
}
/** Sitting stats over games from `withSittings`; games without it are taken as the whole list and get it here. */
export const sessionStats = perList((games: InsightGame[]): SessionStats => {
  const gs = games.some((g) => g.sit) ? games : withSittings(games);
  const sizes = new Map<number, number>();
  const idx: GameFact[][] = [[], [], [], [], []];
  const after = new Map<string, GameFact[]>([
    ['win', []],
    ['draw', []],
    ['loss', []],
    ['loss2', []],
  ]);
  const len = new Map<string, GameFact[]>([
    ['1', []],
    ['2-3', []],
    ['4-6', []],
    ['7+', []],
  ]);
  for (const g of gs) {
    if (!g.sit) continue;
    const { id, index, size, prev, lossesBefore } = g.sit;
    sizes.set(id, size);
    len.get(size === 1 ? '1' : size <= 3 ? '2-3' : size <= 6 ? '4-6' : '7+')!.push(g);
    idx[Math.min(index, 4)].push(g);
    if (prev) after.get(prev)!.push(g);
    if (lossesBefore >= 2) after.get('loss2')!.push(g);
  }
  const all = [...sizes.values()];
  return {
    sessions: all.length,
    multi: all.filter((s) => s > 1).length,
    avgGames: all.length ? round1(all.reduce((a, b) => a + b, 0) / all.length) : 0,
    byIndex: ['1st game', '2nd game', '3rd game', '4th game', '5th game and later'].map((l, i) =>
      scoreRow(String(i + 1), l, idx[i]),
    ),
    after: [
      scoreRow('win', 'After a win', after.get('win')!),
      scoreRow('draw', 'After a draw', after.get('draw')!),
      scoreRow('loss', 'After a loss', after.get('loss')!),
      scoreRow('loss2', 'After 2+ losses', after.get('loss2')!),
    ],
    byLength: [
      scoreRow('1', 'One game', len.get('1')!),
      scoreRow('2-3', '2–3 games', len.get('2-3')!),
      scoreRow('4-6', '4–6 games', len.get('4-6')!),
      scoreRow('7+', '7 or more', len.get('7+')!),
    ],
  };
});

/* ---------------- when you play ---------------- */

const WEEKDAYS = [
  ['1', 'Monday'],
  ['2', 'Tuesday'],
  ['3', 'Wednesday'],
  ['4', 'Thursday'],
  ['5', 'Friday'],
  ['6', 'Saturday'],
  ['0', 'Sunday'],
] as const;
/** Score by weekday, in the browser's time zone. */
export const byWeekday = perList((games: GameFact[]) =>
  groupScores(games, (g) => (hasDay(g) ? String(weekday(g.playedAt)) : undefined), WEEKDAYS),
);

export const HOUR_BLOCKS = [
  ['0', 'Night (0–5)'],
  ['6', 'Morning (6–11)'],
  ['12', 'Afternoon (12–17)'],
  ['18', 'Evening (18–23)'],
] as const;
/** Score by time of day, in the browser's time zone. */
export const byTimeOfDay = perList((games: GameFact[]) =>
  groupScores(
    games,
    (g) => (hasTime(g) ? String(Math.floor(new Date(g.playedAt).getHours() / 6) * 6) : undefined),
    HOUR_BLOCKS,
  ),
);

export type HourCell = Pick<ScoreRow, 'games' | 'pct' | 'wins' | 'draws' | 'losses'>;
/** Games and score per weekday (rows, Monday first) and hour (columns), for the heatmap. */
export function weekHourGrid(games: GameFact[]): HourCell[][] {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ win: 0, draw: 0, loss: 0 })));
  for (const g of games) {
    if (!g.myResult || !hasTime(g)) continue;
    const d = new Date(g.playedAt);
    if (Number.isNaN(d.getTime())) continue;
    const c = grid[(d.getDay() + 6) % 7][d.getHours()];
    c[g.myResult]++;
  }
  return grid.map((row) =>
    row.map(({ win, draw, loss }) => {
      const n = win + draw + loss;
      return { games: n, pct: n ? round1(((win + draw / 2) / n) * 100) : 0, wins: win, draws: draw, losses: loss };
    }),
  );
}

/* ---------------- game length ---------------- */

export const LENGTH_BUCKETS = [
  ['0', 'Under 20 moves'],
  ['20', '20–29 moves'],
  ['30', '30–39 moves'],
  ['40', '40–59 moves'],
  ['60', '60 moves or more'],
] as const;
/** Score by the number of moves (full moves) in the game. */
export const byLength = perList((games: GameFact[]) =>
  groupScores(
    games,
    (g) => {
      if (g.plies === undefined) return undefined;
      const m = Math.ceil(g.plies / 2);
      return m < 20 ? '0' : m < 30 ? '20' : m < 40 ? '30' : m < 60 ? '40' : '60';
    },
    LENGTH_BUCKETS,
  ),
);

/* ---------------- how games end ---------------- */

export interface EndingProfile {
  timeClass: TimeClass;
  games: number;
  /** Shares of all games in this time control, in percent. */
  wonOnTime: number;
  lostOnTime: number;
  resigned: number;
  mated: number;
  draws: number;
}
/** How games of each time control end, most played first. */
export function endingProfile(games: GameFact[]): EndingProfile[] {
  const m = new Map<TimeClass, GameFact[]>();
  for (const g of games) {
    if (!g.myResult) continue;
    const arr = m.get(g.timeClass);
    if (arr) arr.push(g);
    else m.set(g.timeClass, [g]);
  }
  const share = (arr: GameFact[], f: (g: GameFact) => boolean) => round1((arr.filter(f).length / arr.length) * 100);
  return [...m.values()]
    .sort((a, b) => b.length - a.length)
    .map((arr) => ({
      timeClass: arr[0].timeClass,
      games: arr.length,
      wonOnTime: share(arr, (g) => g.myResult === 'win' && g.termination === 'timeout'),
      lostOnTime: share(arr, (g) => g.myResult === 'loss' && g.termination === 'timeout'),
      resigned: share(arr, (g) => g.myResult === 'loss' && g.termination === 'resignation'),
      mated: share(arr, (g) => g.myResult === 'loss' && g.termination === 'checkmate'),
      draws: share(arr, (g) => g.myResult === 'draw'),
    }));
}

/* ---------------- repertoire ---------------- */

/**
 * Opening families played with one colour, most played first. Here `expPct` and `diff` compare with your usual score
 * with that colour against opponents of the same strength: the ratings know nothing of the first move, so against them
 * alone every White opening would look good and every Black one bad.
 */
export function repertoire(games: GameFact[], color: 'white' | 'black', min = 3): ScoreRow[] {
  const mine = games.filter((g) => g.myColor === color);
  const usual = scoreRow(color, color, mine).diff ?? 0;
  const m = new Map<string, GameFact[]>();
  for (const g of mine) {
    if (!g.opening.family) continue;
    const arr = m.get(g.opening.family);
    if (arr) arr.push(g);
    else m.set(g.opening.family, [g]);
  }
  return [...m]
    .filter(([, arr]) => arr.length >= min)
    .map(([k, arr]) => {
      return againstUsual(scoreRow(k, k, arr), usual);
    })
    .sort((a, b) => b.games - a.games);
}

function againstUsual(r: ScoreRow, usual: number): ScoreRow {
  if (r.diff === undefined || r.expPct === undefined) return r;
  return {
    ...r,
    expPct: round1(Math.min(100, Math.max(0, r.expPct + usual))),
    diff: round1(r.diff - usual),
  };
}

/** The games of one opening (`own`, of all `games` in view) by colour, compared as in `repertoire`; colours it was not
 *  played with are left out. */
export function openingScores(games: GameFact[], own: GameFact[]): (ScoreRow & { key: 'white' | 'black' })[] {
  return (['white', 'black'] as const).flatMap((key) => {
    const mine = own.filter((g) => g.myColor === key);
    if (!mine.length) return [];
    const usual = scoreRow(
      key,
      key,
      games.filter((g) => g.myColor === key),
    ).diff;
    return [{ ...againstUsual(scoreRow(key, key === 'white' ? 'As White' : 'As Black', mine), usual ?? 0), key }];
  });
}

/**
 * What each rated game brought, in points, against the ratings and your usual score with that colour (as in
 * `repertoire`), by game id. Over all the games they add up to nothing; over one opening, to the points it won or lost
 * you. Games without ratings are not in it.
 */
export function gamePoints(games: GameFact[]): Map<string, number> {
  const over = new Map<string, number>();
  for (const color of ['white', 'black'] as const) {
    const own = games.filter((g) => g.myColor === color && rated(g));
    const gains = own.map((g) => points(g) - expectedScore(g.myRating!, g.oppRating!));
    const usual = gains.reduce((a, b) => a + b, 0) / own.length;
    own.forEach((g, i) => over.set(g.id, gains[i] - usual));
  }
  return over;
}

/** `gamePoints` added up per opening: by family, and by the full name of the line. Openings played mostly unrated are
 *  left out: the sum would be about a few of their games only. */
export function openingPoints(games: GameFact[], over = gamePoints(games)) {
  const tally = (nameOf: (g: GameFact) => string) => {
    const m = new Map<string, { games: number; rated: number; sum: number }>();
    for (const g of games) {
      const k = nameOf(g);
      let t = m.get(k);
      if (!t) m.set(k, (t = { games: 0, rated: 0, sum: 0 }));
      t.games++;
      const v = over.get(g.id);
      if (v === undefined) continue;
      t.rated++;
      t.sum += v;
    }
    return new Map([...m].flatMap(([k, t]) => (t.rated * 2 > t.games ? [[k, round1(t.sum)] as const] : [])));
  };
  return { family: tally((g) => g.opening.family), line: tally((g) => g.opening.name) };
}

/** The points of these games added up as they were played: the total at the end of each month with a game in it. */
export function pointsByMonth(own: GameFact[], over: Map<string, number>): { date: string; value: number }[] {
  const months = new Map<string, number>();
  let sum = 0;
  for (const g of chrono(own)) {
    const v = over.get(g.id);
    if (v === undefined || !hasMonth(g)) continue;
    sum += v;
    months.set(`${localMonth(g.playedAt)}-01`, round1(sum));
  }
  return [...months].map(([date, value]) => ({ date, value }));
}

/* ---------------- opponents ---------------- */

export interface OpponentRow extends ScoreRow {
  platform: Platform;
  /** when you last met, for `dayLabel` */
  last: Pick<GameFact, 'playedAt' | 'partialDate'>;
}
/** Opponents met at least `min` times, most games first. */
export function opponents(games: GameFact[], min = 3): OpponentRow[] {
  const m = new Map<string, GameFact[]>();
  for (const g of games) {
    if (!g.opponent) continue;
    const k = `${g.platform}|${g.opponent.toLowerCase()}`;
    const arr = m.get(k);
    if (arr) arr.push(g);
    else m.set(k, [g]);
  }
  return [...m]
    .filter(([, arr]) => arr.length >= min)
    .map(([k, arr]) => {
      const { playedAt, partialDate } = arr.reduce((a, g) => (g.playedAt > a.playedAt ? g : a));
      return {
        ...scoreRow(k, arr[arr.length - 1].opponent!, arr),
        platform: arr[0].platform,
        last: { playedAt, partialDate },
      };
    })
    .sort((a, b) => b.games - a.games || (a.last.playedAt < b.last.playedAt ? 1 : -1));
}
