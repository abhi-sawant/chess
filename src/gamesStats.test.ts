import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ClockFact, SideClock } from './db/clockFacts';
import { addGames, type GameFact } from './db/gameFacts';
import { db, type Game } from './db/schema';
import { gamesHref, readGamesUrl, statsGames } from './gamesFilter';
import { countGames, openingFamilies, openingVariations, type GamesFilter } from './gamesQuery';
import { extract } from './import/detect';
import { deriveMine } from './import/deriveMine';
import { normalizeGame } from './import/normalizeGame';
import { applyFilters, endings, openingTree, TERMINATION_LABEL, type Filters } from './stats';
import { joinClocks, timeSummary, troubleScores } from './stats/timeInsights';

// A number on a statistics page must open exactly the games it counted.
const count = (f: Partial<GamesFilter>) =>
  countGames(readGamesUrl(new URLSearchParams(gamesHref(f).split('?')[1])).filter);
let facts: GameFact[] = [];

describe('Games filters against the statistics', () => {
  beforeAll(async () => {
    const months = JSON.parse(readFileSync('demo-data.json', 'utf8')) as Record<string, unknown>;
    const { items } = extract(JSON.stringify(Object.fromEntries(Object.entries(months).slice(-14))));
    const games = items.slice(0, 350).flatMap((item, i): Game[] => {
      try {
        const g = normalizeGame(item.pgn, item.api);
        const mine = deriveMine(g, [{ platform: 'chesscom', name: 'testuser' }]);
        if (i % 50 === 0) return [g]; // not matched
        if (i % 50 === 1) return [{ ...mine, rated: false }];
        if (i % 50 === 2) return [{ ...mine, playedAt: '1970-01-01T00:00:00Z', partialDate: 'none' }];
        if (i % 50 === 3) return [{ ...mine, playedAt: `${mine.playedAt.slice(0, 10)}T00:00:00Z` }];
        return [mine];
      } catch {
        return [];
      }
    });
    await addGames(db, games);
    facts = await db.gameFacts.orderBy('playedAt').toArray();
    expect(facts.length).toBeGreaterThan(200);
  }, 60_000);

  const day = () => {
    const days = facts.filter((g) => !g.partialDate).map((g) => g.playedAt.slice(0, 10));
    return { from: days[Math.floor(days.length / 4)], to: days[Math.floor(days.length / 2)] };
  };

  it('counts the same games under every filter of the statistics pages', async () => {
    const { from, to } = day();
    const cases: Filters[] = [
      {},
      { color: 'black' },
      { rated: true },
      { from },
      { to },
      { from, to, color: 'white', timeClass: facts[50].timeClass },
      { from, to: from },
      { platform: 'chesscom', from, to, rated: true },
    ];
    for (const f of cases) {
      const n = applyFilters(facts, f).length;
      expect(n, JSON.stringify(f)).toBeGreaterThan(0);
      expect(await count(statsGames(f)), JSON.stringify(f)).toBe(n);
    }
    expect(await count({ mine: 'no' })).toBe(facts.length - applyFilters(facts, {}).length);
    expect(await count({ rated: 'no' })).toBe(facts.filter((g) => g.rated === false).length);
  });

  it('counts endings, openings and time trouble the same', async () => {
    const mine = applyFilters(facts, {});
    for (const row of endings(mine)) {
      const ending = Object.entries(TERMINATION_LABEL).find(([, l]) => l === row.ending)![0] as GameFact['termination'];
      expect(await count({ ...statsGames(), ending, result: 'loss' })).toBe(row.lost);
      expect(await count({ ...statsGames(), ending, result: 'win' })).toBe(row.won);
    }
    const tree = openingTree(mine);
    for (const fam of tree.slice(0, 8)) {
      expect(await count({ ...statsGames(), opening: fam.name })).toBe(fam.games);
      expect((await openingVariations(fam.name)).length).toBe(fam.variations.length);
      for (const v of fam.variations.slice(0, 3))
        expect(await count({ ...statsGames(), opening: fam.name, variation: v.name })).toBe(v.games);
    }
    expect(await openingFamilies()).toHaveLength(tree.length);

    const clocks = joinClocks(mine);
    const s = timeSummary(clocks);
    expect(s.lostOnTime).toBeGreaterThan(0);
    const keys = { me: 'onlyMe', opp: 'onlyOpp', both: 'both', none: 'neither' } as const;
    for (const row of troubleScores(clocks))
      expect(await count({ ...statsGames(), trouble: keys[row.key as keyof typeof keys] }), row.key).toBe(row.games);
    const me = clocks.filter((c) => c.me.low !== undefined).length;
    expect(await count({ ...statsGames(), trouble: 'me' })).toBe(me);
  });

  it('knows nothing of time trouble without clocks', async () => {
    const side: SideClock = { end: 5, min: 5, low: 40, left: [null, null, null, null] };
    const clk: ClockFact = { base: 300, inc: 0, w: side, b: { ...side, low: undefined } };
    const before = await count({ trouble: 'neither' });
    await db.gameFacts.bulkPut([
      { ...facts[100], id: 'noclock', clk: undefined, myColor: 'white' },
      { ...facts[100], id: 'clock', clk, myColor: 'white' },
    ]);
    expect(await count({ trouble: 'neither' })).toBe(before);
    await db.gameFacts.bulkDelete(['noclock', 'clock']);
  });
});
