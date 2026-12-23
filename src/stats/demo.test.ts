import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { demoFacts } from './demoFacts';
import { resultFindings } from './findings';
import { applyFilters, ratingByPlatform, splits } from './index';
import { preGameRatings, repertoire, scoreRow, sessionStats, upsets, withSittings } from './insights';

/** The stats over the real games of demo-data.json, where a wrong method shows and made-up games would hide it. */
const games = demoFacts();
const pre = withSittings(preGameRatings(games));

/** mulberry32, so every run shuffles the same way */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The games with their results dealt out again at random: nothing is left to find in them. */
function shuffled(gs: GameFact[], rnd: () => number): GameFact[] {
  const r = gs.map((g) => g.myResult);
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return withSittings(gs.map((g, i) => ({ ...g, myResult: r[i] })));
}

describe('stats over the demo games', () => {
  it('are read from every game', () => {
    expect(games).toHaveLength(2423);
  });

  it('does not let a game’s own result pick its opponent’s strength', () => {
    const by = (rows: ReturnType<typeof splits>) => Object.fromEntries(rows.map((r) => [r.label, r]));
    // Chess.com's ratings from after the game: a win puts the opponent below you
    const after = by(splits(games));
    expect(after['Opponent 26-99 higher'].winPct).toBe(0);
    expect(after['Opponent 26-99 lower'].winPct).toBeGreaterThan(99);
    const before = by(splits(pre));
    expect(before['Opponent 26-99 higher']).toMatchObject({ games: 27, winPct: 14.8 });
    expect(before['Opponent 26-99 lower']).toMatchObject({ games: 25, winPct: 52 });
    expect(before['Even (within 25)'].games).toBe(2361);
  });

  it('never moves an opponent by your own swing while your rating settles', () => {
    const stored = new Map(games.map((g) => [g.id, g]));
    for (const g of pre) if (g.oppRating) expect(Math.abs(g.oppRating - stored.get(g.id)!.oppRating!)).toBeLessThan(11);
    // 817 to 874 against an 816 player: an even game, once the second-best upset
    expect(upsets(pre).wins.map((u) => u.game.myRating)).not.toContain(817);
  });

  it('finds the peak inside a day', () => {
    const [p] = ratingByPlatform(games, 'rapid', pre);
    expect(p.summary).toMatchObject({ now: 795, peak: 1036, belowPeak: -241 });
    expect(Math.max(...p.series.map((x) => x.rating))).toBe(965);
  });

  it('keeps the games a filter leaves out in the sittings', () => {
    const after = (gs: typeof pre) => Object.fromEntries(sessionStats(gs).after.map((r) => [r.key, r]));
    const white = applyFilters(pre, { color: 'white' });
    expect(after(white).loss2).toMatchObject({ games: 92, pct: 34.8 });
    expect(after(white).win).toMatchObject({ games: 253, pct: 58.1 });
    // both colours together make up the whole
    const black = applyFilters(pre, { color: 'black' });
    expect(after(white).loss2.games + after(black).loss2.games).toBe(after(pre).loss2.games);
  });

  it('compares openings with your usual score with that colour', () => {
    for (const color of ['white', 'black'] as const) {
      const rows = repertoire(pre, color, 1).filter((r) => r.ratedGames);
      const n = rows.reduce((a, r) => a + r.ratedGames, 0);
      // against the ratings alone White's average is +2 and Black's -2.5
      const plain = scoreRow('', '', applyFilters(pre, { color })).diff!;
      expect(Math.abs(plain)).toBeGreaterThan(1.9);
      expect(Math.abs(rows.reduce((a, r) => a + r.diff! * r.ratedGames, 0) / n)).toBeLessThan(0.1);
    }
  });

  it('rarely finds anything in shuffled results', () => {
    const rnd = random(1);
    const RUNS = 60;
    for (const gs of [pre, pre.slice(-600)]) {
      let found = 0;
      for (let i = 0; i < RUNS; i++)
        // "lost on time" is a plain share of your losses, not a difference that luck could make
        if (resultFindings(shuffled(gs, rnd)).some((f) => f.id !== 'lost-on-time')) found++;
      // built for 5% of the runs; testing each group on its own gave 63-84%
      expect(found / RUNS).toBeLessThanOrEqual(0.12);
    }
  }, 30_000);

  it('still finds a real difference', () => {
    expect(resultFindings(pre).map((f) => f.id)).toContain('short-games');
  });
});
