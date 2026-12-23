import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import { applyFilters, endings, openingTree, ratingByPlatform } from './index';
import {
  byLength,
  byRatingGap,
  expectedScore,
  gamePoints,
  likelyRange,
  mostlyRated,
  openingPoints,
  openingScores,
  opponents,
  overall,
  performanceByPool,
  performanceRating,
  pointsByMonth,
  preGameRatings,
  repertoire,
  scoreRow,
  sessions,
  sessionStats,
  streaks,
  upsets,
  weekHourGrid,
  withSittings,
} from './insights';

let n = 0;
function g(over: Partial<GameFact> = {}): GameFact {
  n++;
  return {
    id: `g${n}`,
    platform: 'chesscom',
    playedAt: new Date(Date.UTC(2026, 0, 1, 12, n)).toISOString(),
    timeClass: 'blitz',
    termination: 'resignation',
    myColor: 'white',
    myResult: 'win',
    myRating: 1500,
    oppRating: 1500,
    opponent: 'opp',
    opening: { eco: 'C50', name: 'Italian Game', family: 'Italian Game' },
    plies: 60,
    ...over,
  };
}
const at = (min: number) => new Date(Date.UTC(2026, 0, 1, 12, 0) + min * 60_000).toISOString();

describe('expectation', () => {
  it('is half against an equal opponent and about 0.64 at +100', () => {
    expect(expectedScore(1500, 1500)).toBe(0.5);
    expect(expectedScore(1600, 1500)).toBeCloseTo(0.64, 2);
  });

  it('scores draws as half and compares with the expectation', () => {
    const r = scoreRow('x', 'x', [
      g({ myResult: 'win' }),
      g({ myResult: 'draw' }),
      g({ myResult: 'loss' }),
      g({ myResult: 'win', myRating: undefined }),
    ]);
    expect(r.pct).toBe(62.5);
    expect(r.ratedGames).toBe(3);
    expect(r.expPct).toBe(50);
    expect(r.diff).toBe(0);
    expect(overall([g(), g({ myResult: 'loss' }), g()]).pointsVsExpected).toBe(0.5);
  });
});

describe('performance rating', () => {
  it('equals the opponents rating at 50% and rises with the score', () => {
    expect(performanceRating([g({ myResult: 'win' }), g({ myResult: 'loss' })])).toBe(1500);
    const p = performanceRating([g(), g(), g({ myResult: 'loss' })])!;
    expect(p).toBeGreaterThan(1600);
    expect(p).toBeLessThan(1650);
  });

  it('is capped at 800 above the opponents for a perfect score', () => {
    expect(performanceRating([g(), g()])).toBe(2300);
  });

  it('is split by site and time control', () => {
    const pools = performanceByPool([g(), g({ platform: 'lichess' }), g({ timeClass: 'rapid' }), g()]);
    expect(pools.map((p) => `${p.platform} ${p.timeClass} ${p.games}`)).toEqual([
      'chesscom blitz 2',
      'lichess blitz 1',
      'chesscom rapid 1',
    ]);
  });
});

describe('rating gap and upsets', () => {
  it('puts games in the right gap bucket', () => {
    const rows = byRatingGap([g({ oppRating: 1750 }), g({ oppRating: 1300 }), g({ oppRating: 1510 })]);
    expect(rows.find((r) => r.key === '200')!.games).toBe(1);
    expect(rows.find((r) => r.key === '-200')!.games).toBe(1);
    expect(rows.find((r) => r.key === '0')!.games).toBe(1);
  });

  it('lists the biggest upsets first', () => {
    const u = upsets([
      g({ oppRating: 1600 }),
      g({ oppRating: 1800 }),
      g({ myResult: 'loss', oppRating: 1200 }),
      g({ myResult: 'loss', oppRating: 1700 }),
      // level players: no upset
      g({ oppRating: 1520 }),
      g({ myResult: 'loss', oppRating: 1480 }),
    ]);
    expect(u.wins.map((x) => x.gap)).toEqual([300, 100]);
    expect(u.losses.map((x) => x.gap)).toEqual([-300]);
  });
});

describe('margins', () => {
  it('stay wide next to 0% and 100%', () => {
    expect(likelyRange(100, 10)).toEqual([72, 100]);
    expect(likelyRange(0, 10)).toEqual([0, 28]);
    expect(likelyRange(50, 100)).toEqual([40, 60]);
    expect(likelyRange(0, 0)).toEqual([0, 100]);
  });

  it('leave the difference out when most games are unrated', () => {
    const unrated = [1, 2, 3].map(() => g({ myRating: undefined }));
    expect(mostlyRated(scoreRow('', '', [g(), ...unrated]))).toBe(false);
    expect(mostlyRated(scoreRow('', '', [g(), g(), g(), g(), ...unrated]))).toBe(true);
    expect(mostlyRated(scoreRow('', '', []))).toBe(false);
  });
});

describe('streaks', () => {
  it('finds the longest runs and the current one', () => {
    const s = streaks(
      ['win', 'win', 'win', 'draw', 'loss', 'loss', 'win', 'draw', 'draw'].map((r, i) =>
        g({ myResult: r as GameFact['myResult'], playedAt: at(i) }),
      ),
    );
    expect(s.longestWin).toBe(3);
    expect(s.longestLoss).toBe(2);
    expect(s.longestUnbeaten).toBe(4);
    expect(s.current).toEqual({ result: 'draw', length: 2 });
  });
});

describe('sessions', () => {
  it('splits on long gaps and skips daily games', () => {
    const ss = sessions([
      g({ playedAt: at(0) }),
      g({ playedAt: at(10) }),
      g({ playedAt: at(20), timeClass: 'daily' }),
      g({ playedAt: at(30) }),
      g({ playedAt: at(200) }),
    ]);
    expect(ss.map((s) => s.length)).toEqual([3, 1]);
  });

  it('scores the game after a loss and after two losses', () => {
    const results = ['loss', 'loss', 'win', 'loss', 'draw'] as const;
    const st = sessionStats(results.map((r, i) => g({ myResult: r, playedAt: at(i * 10) })));
    expect(st.sessions).toBe(1);
    const after = Object.fromEntries(st.after.map((r) => [r.key, r]));
    expect(after.loss.games).toBe(3); // loss, win, draw follow a loss
    expect(after.loss.pct).toBe(50);
    expect(after.loss2.games).toBe(1);
    expect(after.loss2.wins).toBe(1);
    expect(after.win.games).toBe(1);
    expect(st.byIndex[4].games).toBe(1);
  });
});

describe('sittings under a filter', () => {
  it('still count the games the filter left out', () => {
    // lost twice as Black, then a win as White: that win came after two losses, third in the sitting
    const all = withSittings([
      g({ myColor: 'black', myResult: 'loss', playedAt: at(0) }),
      g({ myColor: 'black', myResult: 'loss', playedAt: at(10) }),
      g({ playedAt: at(20) }),
    ]);
    const st = sessionStats(all.filter((x) => x.myColor === 'white'));
    expect(st.after.find((r) => r.key === 'loss2')).toMatchObject({ games: 1, wins: 1 });
    expect(st.byIndex.map((r) => r.games)).toEqual([0, 0, 1, 0, 0]);
    expect([st.sessions, st.avgGames]).toEqual([1, 3]);
  });
});

describe('endings and openings', () => {
  it('count draws by how they came about', () => {
    const rows = endings([g({ myResult: 'draw', termination: 'repetition' }), g(), g({ myResult: 'loss' })]);
    expect(rows).toEqual([
      { key: 'resignation', ending: 'Resignation', won: 1, lost: 1, drawn: 0 },
      { key: 'repetition', ending: 'Repetition', won: 0, lost: 0, drawn: 1 },
    ]);
  });

  it('gives a family its most common code', () => {
    const o = (eco: string, name: string) => g({ opening: { eco, name, family: 'Italian Game' } });
    const [fam] = openingTree([
      o('C54', 'Italian Game: Classical'),
      o('C50', 'Italian Game'),
      o('C50', 'Italian Game'),
    ]);
    expect([fam.eco, fam.variations.map((v) => v.eco)]).toEqual(['C50', ['C50', 'C54']]);
    expect(fam).not.toHaveProperty('ecos');
  });
});

describe('groups', () => {
  it('buckets game length in full moves', () => {
    const rows = byLength([g({ plies: 30 }), g({ plies: 39 }), g({ plies: 130 })]);
    expect(rows.map((r) => r.games)).toEqual([1, 1, 0, 0, 1]);
  });

  it('builds a repertoire per colour and keeps repeat opponents', () => {
    const games = [
      g(),
      g(),
      g(),
      g({ myColor: 'black', opening: { eco: 'B20', name: 'Sicilian Defense', family: 'Sicilian Defense' } }),
      g({ opponent: 'Other' }),
    ];
    expect(repertoire(games, 'white').map((r) => [r.label, r.games])).toEqual([['Italian Game', 4]]);
    expect(repertoire(games, 'black')).toEqual([]);
    expect(opponents(games).map((r) => [r.label, r.games])).toEqual([['opp', 4]]);
    const undated = games.map((g) => ({ ...g, playedAt: '1970-01-01T00:00:00Z', partialDate: 'none' as const }));
    expect(opponents(undated)[0].last).toEqual({ playedAt: '1970-01-01T00:00:00Z', partialDate: 'none' });
  });
});

describe('pre-game ratings', () => {
  it('takes Chess.com ratings back to before the game and keeps Lichess ones', () => {
    const out = preGameRatings([
      g({ playedAt: at(0), myRating: 1500, oppRating: 1490 }),
      g({ playedAt: at(1), myRating: 1508, oppRating: 1600 }),
      g({ playedAt: at(2), myRating: 1500, oppRating: 1400, myResult: 'loss' }),
      g({ playedAt: at(3), myRating: 1800, oppRating: 1800, platform: 'lichess' }),
      g({ playedAt: at(4), myRating: 1700, oppRating: 1700 }),
      g({ playedAt: at(5), myRating: 1757, oppRating: 1699 }),
    ]);
    expect(out.map((x) => [x.myRating, x.oppRating])).toEqual([
      [undefined, undefined], // first game of the pool
      [1500, 1608],
      [1508, 1392],
      [1800, 1800],
      [undefined, undefined], // a jump of 200 in one game
      [1700, 1709], // a swing of 57 while your rating settles moves the opponent by 10 at most
    ]);
  });
});

describe('correspondence games', () => {
  // started first, finished last: its win is on top of the rating of the game played meanwhile
  const games = [
    g({ id: 'first', timeClass: 'daily', playedAt: at(0), endedAt: at(1), myRating: 1500 }),
    g({ id: 'long', timeClass: 'daily', playedAt: at(2), endedAt: at(900), myRating: 1516 }),
    g({ id: 'short', timeClass: 'daily', playedAt: at(5), endedAt: at(6), myRating: 1508 }),
  ];
  it('count for the rating when they end', () => {
    expect(preGameRatings(games).map((x) => [x.id, x.myRating])).toEqual([
      ['first', undefined],
      ['long', 1508],
      ['short', 1500],
    ]);
    const [p] = ratingByPlatform(games, 'daily', preGameRatings(games));
    expect(p.summary).toMatchObject({ now: 1516, peak: 1516 });
    expect(p.series.at(-1)).toMatchObject({ rating: 1516 });
  });
});

describe('weekHourGrid', () => {
  it('leaves out a game with an impossible date', () => {
    const grid = weekHourGrid([g(), g({ playedAt: '2026-31-12T10:00:00Z' })]);
    expect(grid.flat().reduce((a, c) => a + c.games, 0)).toBe(1);
  });
});

describe('accounts and casual games', () => {
  it('takes the rating before a game from the same account', () => {
    const [, , c, d] = preGameRatings([
      g({ account: 'Main', myRating: 1260, oppRating: 1255 }),
      g({ account: 'Alt', myRating: 1200, oppRating: 1210 }),
      g({ account: 'main', myRating: 1268, oppRating: 1252 }),
      g({ account: 'Alt', myRating: 1192, oppRating: 1218, myResult: 'loss' }),
    ]);
    expect(c).toMatchObject({ myRating: 1260, oppRating: 1260 });
    expect(d).toMatchObject({ myRating: 1200, oppRating: 1210 });
  });

  it('gives each account its own performance', () => {
    const pools = performanceByPool([g({ account: 'Main' }), g({ account: 'Main' }), g({ account: 'Alt' })]);
    expect(pools.map((p) => [p.account, p.games])).toEqual([
      ['Main', 2],
      ['Alt', 1],
    ]);
    expect(performanceByPool([g({ account: 'Main' })])[0].account).toBeUndefined();
  });

  it('counts a casual game in the score but not in the expectation', () => {
    const row = scoreRow('', '', [g(), g({ rated: true }), g({ rated: false, oppRating: 2400 })]);
    expect(row).toMatchObject({ games: 3, ratedGames: 2, expPct: 50 });
    expect(upsets([g({ rated: false, oppRating: 2400 })]).wins).toEqual([]);
    expect(applyFilters([g(), g({ rated: false })], { rated: true })).toHaveLength(1);
  });
});

describe('points of an opening', () => {
  const sicilian = { eco: 'B20', name: 'Sicilian Defense: Open', family: 'Sicilian Defense' };
  const games = [
    g({ playedAt: '2026-01-05T12:00:00Z' }),
    g({ playedAt: '2026-01-06T12:00:00Z', myResult: 'loss', opening: sicilian }),
    g({ playedAt: '2026-02-05T12:00:00Z', myResult: 'loss', opening: sicilian }),
    g({ playedAt: '2026-02-06T12:00:00Z', myResult: 'draw', myRating: undefined, opening: sicilian }),
    // the only game as Black: it is the usual with Black, so it brings nothing
    g({ playedAt: '2026-02-07T12:00:00Z', myColor: 'black' }),
  ];
  const over = gamePoints(games);
  it('counts them against the ratings and the usual score with the colour', () => {
    // as White 1 of 3 where 1.5 was expected: usually half a point in three games short
    expect([...over.values()].map((v) => Math.round(v * 100) / 100)).toEqual([0.67, -0.33, -0.33, 0]);
    expect([...openingPoints(games).family]).toEqual([
      ['Italian Game', 0.7],
      ['Sicilian Defense', -0.7],
    ]);
    expect(openingPoints(games).line.get('Sicilian Defense: Open')).toBe(-0.7);
  });
  it('leaves out an opening played mostly unrated', () => {
    const unrated = [...games, ...[1, 2].map(() => g({ myRating: undefined, opening: sicilian }))];
    expect(openingPoints(unrated).family.has('Sicilian Defense')).toBe(false);
  });
  it('adds them up month by month, whatever order the games come in', () => {
    const own = games.filter((x) => x.opening === sicilian).reverse();
    expect(pointsByMonth(own, over)).toEqual([
      { date: '2026-01-01', value: -0.3 },
      { date: '2026-02-01', value: -0.7 },
    ]);
  });
  it('gives the same comparison per colour as the repertoire tables', () => {
    const own = games.filter((x) => x.opening.family === 'Italian Game');
    expect(openingScores(games, own).map((r) => [r.key, r.games])).toEqual([
      ['white', 1],
      ['black', 1],
    ]);
    const [white] = openingScores(games, own);
    const [same] = repertoire(games, 'white', 1).filter((r) => r.label === 'Italian Game');
    expect([white.pct, white.expPct, white.diff]).toEqual([same.pct, same.expPct, same.diff]);
  });
});
