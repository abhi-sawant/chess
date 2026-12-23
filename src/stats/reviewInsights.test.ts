import { describe, expect, it } from 'vitest';
import type { GameFact } from '../db/gameFacts';
import type { ReviewFact, SideFacts } from '../review/reviewFacts';
import {
  accuracyByMonth,
  balancedSample,
  conversion,
  joinReviews,
  openingOutcomes,
  phaseStats,
  qualitySummary,
  reviewBias,
  thrownGames,
  weakestPhase,
} from './reviewInsights';

let n = 0;
function side(over: Partial<SideFacts> = {}): SideFacts {
  return {
    acc: 80,
    phaseAcc: [90, 80, 70],
    acpl: 30,
    inacc: 1,
    mistakes: 1,
    blunders: 0,
    misses: 0,
    errByPhase: [0, 1, 0],
    movesByPhase: [10, 10, 5],
    why: [],
    gifts: 0,
    punished: 0,
    ...over,
  };
}
function pair(over: { game?: Partial<GameFact>; fact?: Partial<ReviewFact>; me?: Partial<SideFacts> } = {}) {
  n++;
  const game: GameFact = {
    id: `g${n}`,
    platform: 'chesscom',
    playedAt: `2026-0${1 + (n % 3)}-10T12:00:00Z`,
    timeClass: 'blitz',
    termination: 'resignation',
    myColor: 'white',
    myResult: 'win',
    opening: { eco: 'C50', name: 'Italian Game', family: 'Italian Game' },
    reviewed: 1,
    ...over.game,
  };
  const me = side(over.me);
  const fact: ReviewFact = {
    gameId: game.id,
    createdAt: 'x',
    v: 1,
    m: { lichess: { w: me, b: side({ acc: 70 }) }, chesscom: { w: me, b: me }, custom: { w: me, b: me } },
    ...over.fact,
  };
  return { game, fact };
}
function join(ps: ReturnType<typeof pair>[]) {
  return joinReviews(
    ps.map((p) => p.game),
    new Map(ps.map((p) => [p.game.id, p.fact])),
    'lichess',
  );
}

describe('review insights', () => {
  it('reads your side by colour and skips games without a fact', () => {
    const rs = join([pair(), pair({ game: { myColor: 'black' } }), pair({ fact: { m: undefined } })]);
    expect(rs.map((r) => [r.color, r.me.acc, r.opp.acc])).toEqual([
      ['w', 80, 70],
      ['b', 70, 80],
    ]);
  });

  it('summarizes errors per game and the first mistake', () => {
    const s = qualitySummary(
      join([
        pair({ me: { blunders: 2, firstError: 21 } }),
        pair({ me: { blunders: 0, mistakes: 0, firstError: undefined } }),
      ]),
    );
    expect(s.blunders).toBe(1);
    expect(s.clean).toBe(50);
    expect(s.firstErrorMove).toBe(11);
    expect(s.acc).toBe(80);
    expect(s.oppAcc).toBe(70);
  });

  it('rates phases by errors per move and finds the weakest', () => {
    const many = Array.from({ length: 12 }, () => pair({ me: { errByPhase: [0, 1, 2] } }));
    const rows = phaseStats(join(many));
    expect(rows.map((r) => r.errPer10)).toEqual([0, 1, 4]);
    expect(weakestPhase(rows)?.phase).toBe('Endgame');
    expect(weakestPhase(phaseStats(join(many.slice(0, 3))))).toBeUndefined();
  });

  it('names the phase where you trail your opponents, not the one that is hard for everyone', () => {
    // most errors in the middlegame, but fewer than the opponents' there; behind only in the endgame
    const ps = Array.from({ length: 12 }, () => pair({ me: { errByPhase: [0, 2, 1], phaseAcc: [90, 67, 80] } }));
    const facts = ps.map((p) => ({
      ...p,
      fact: {
        ...p.fact,
        m: {
          ...p.fact.m!,
          lichess: { w: p.fact.m!.lichess.w, b: side({ errByPhase: [0, 3, 0], phaseAcc: [85, 63, 87] }) },
        },
      },
    }));
    const rows = phaseStats(join(facts));
    expect(rows.map((r) => r.gap)).toEqual([5, 4, -7]);
    expect(weakestPhase(rows)?.phase).toBe('Endgame');
    // ahead everywhere: no weakest phase
    expect(weakestPhase(rows.slice(0, 2))).toBeUndefined();
  });

  it('notices when mostly losses were reviewed, and picks games that even it out', () => {
    // 40 wins, 40 losses and 20 draws; 24 losses reviewed
    const ps = Array.from({ length: 100 }, (_, i) =>
      pair({
        game: {
          myResult: i % 5 === 4 ? 'draw' : i % 5 < 2 ? 'win' : 'loss',
          reviewed: i % 5 > 1 && i % 5 < 4 && i < 60 ? 1 : 0,
        },
      }),
    );
    const games = ps.map((p) => p.game);
    const rs = join(ps);
    expect(rs).toHaveLength(24);
    expect(reviewBias(games, rs)).toEqual({ result: 'loss', reviewedPct: 100, allPct: 40 });
    const pick = new Set(balancedSample(games));
    const picked = games.filter((x) => pick.has(x.id));
    expect(picked.some((x) => x.reviewed)).toBe(false);
    const count = (r: string) => picked.filter((x) => x.myResult === r).length;
    expect([count('win'), count('draw'), count('loss')]).toEqual([24, 12, 0]);
    // with those reviewed too the mix is right again
    const after = ps.map((p) => (pick.has(p.game.id) ? { ...p, game: { ...p.game, reviewed: 1 as const } } : p));
    expect(reviewBias(games, join(after))).toBeUndefined();
    expect(balancedSample(after.map((p) => p.game))).toEqual([]);
    expect(balancedSample(games, 12)).toHaveLength(12);
  });

  it('counts converted and saved games, and lists thrown ones', () => {
    const rs = join([
      pair({ fact: { wWinning: 15 } }),
      pair({ fact: { wWinning: 15, wThrow: { ply: 31, loss: 60 } }, game: { myResult: 'loss' } }),
      pair({ fact: { bWinning: 9 }, game: { myResult: 'draw' } }),
      pair({ fact: { bWinning: 9 }, game: { myResult: 'loss' } }),
    ]);
    const c = conversion(rs);
    expect([c.winning, c.converted, c.convertedPct, c.lostFromWinning]).toEqual([2, 1, 50, 1]);
    expect([c.losing, c.saved, c.savedPct]).toEqual([2, 1, 50]);
    expect(thrownGames(rs).map((t) => [t.winningPly, t.throwPly])).toEqual([[15, 31]]);
  });

  it('averages the eval after the opening from your side', () => {
    const ps = [
      ...Array.from({ length: 5 }, () => pair({ fact: { win20: 60 } })),
      ...Array.from({ length: 5 }, () => pair({ fact: { win20: 60 }, game: { myColor: 'black' } })),
    ];
    const o = openingOutcomes(join(ps));
    expect(o.map((x) => [x.color, x.win20])).toEqual([
      ['white', 60],
      ['black', 40],
    ]);
  });

  it('keeps months with enough games', () => {
    const pts = accuracyByMonth(join(Array.from({ length: 9 }, () => pair())));
    expect(pts.map((p) => p.games)).toEqual([3, 3, 3]);
    expect(pts[0].date).toMatch(/^2026-0\d-01$/);
  });
});
