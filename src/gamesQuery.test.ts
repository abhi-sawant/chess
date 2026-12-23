import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import { deleteGames, putGames, putReviews } from './db/gameFacts';
import { db, type Game, type MyResult, type TimeClass } from './db/schema';
import type { ReviewFact } from './review/reviewFacts';
import type { StoredReview } from './review/types';
import { NO_FILTER } from './gamesFilter';
import { createAnswers } from './positions/answers';
import { packWhy } from './review/reasonKinds';
import { searchWords } from './searchText';
import { accuraciesOf, allGameIds, countGames, headToHead, findGames, pageGames, type GamesFilter } from './gamesQuery';
import { reviewQueue } from './ui/reviewQueue';

const CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid'];
const RESULTS: Array<MyResult | undefined> = ['win', 'loss', 'draw', undefined];
const DAY = 86_400_000;
const T0 = Date.parse('2026-01-01T00:00:00Z');

function game(i: number): Game {
  return {
    id: `g${String(i).padStart(4, '0')}`,
    platform: i % 13 < 6 ? 'chesscom' : i % 13 < 10 ? 'lichess' : 'other',
    playedAt: new Date(T0 + i * DAY).toISOString(),
    timeControl: '300',
    timeClass: CLASSES[i % 3],
    white: i % 2 ? 'me' : `opp${i % 7}`,
    black: i % 2 ? `opp${i % 7}` : 'me',
    result: '1-0',
    termination: 'resignation',
    moves: Array<string>(20).fill('x'),
    pgn: '',
    opening: { eco: 'C20', name: i % 5 === 0 ? 'Sicilian Defense' : 'Italian Game', family: 'x', plies: 3 },
    myResult: RESULTS[i % 4],
    opponent: i % 9 === 0 ? undefined : i % 7 === 3 ? 'opp3-fan' : `opp${i % 7}`,
  };
}

const F = (f: Partial<GamesFilter> = {}): GamesFilter => ({
  ...NO_FILTER,
  ...f,
});
const N = 120;
const games = Array.from({ length: N }, (_, i) => game(i));
// reviewed: every 10th game
const reviewed = new Set(games.filter((_, i) => i % 10 === 0).map((g) => g.id));

/** the plain in-memory answer the indexed query has to match */
function expected(f: GamesFilter): Game[] {
  const words = searchWords(f.search);
  return games
    .filter((g) => f.timeClass === 'all' || g.timeClass === f.timeClass)
    .filter((g) => f.platform === 'all' || g.platform === f.platform)
    .filter((g) => f.result === 'all' || g.myResult === f.result)
    .filter((g) => f.review === 'all' || (f.review === 'reviewed') === reviewed.has(g.id))
    .filter((g) => !f.opponent || g.opponent?.toLowerCase() === f.opponent.toLowerCase())
    .filter((g) => {
      const text = `${g.opponent ?? `${g.white} ${g.black}`} ${g.opening.name} ${g.opening.eco}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
}

describe('gamesQuery', () => {
  beforeAll(async () => {
    await putGames(db, games);
    await putReviews(
      db,
      games
        .filter((g) => reviewed.has(g.id))
        .map((g) => ({ gameId: g.id, version: 2, plies: [] }) as unknown as StoredReview),
    );
  });

  const cases: Array<[string, Partial<GamesFilter>]> = [
    ['no filter', {}],
    ['time control', { timeClass: 'blitz' }],
    ['result', { result: 'loss' }],
    ['time control and result', { timeClass: 'rapid', result: 'win' }],
    ['platform', { platform: 'lichess' }],
    ['platform with time control', { platform: 'chesscom', timeClass: 'blitz' }],
    ['platform with result and search', { platform: 'other', result: 'loss', search: 'italian' }],
    ['platform with reviewed', { platform: 'chesscom', review: 'reviewed' }],
    ['search', { search: 'sicilian' }],
    ['search in another order, with the ECO code', { search: 'Défense, SICILIAN c20' }],
    ['your own name, which is in every game', { search: 'me' }],
    ['one opponent', { opponent: 'OPP2' }],
    ['one opponent with result and search', { opponent: 'opp4', result: 'win', search: 'italian' }],
    ['search and result', { search: 'opp3', result: 'draw' }],
    ['reviewed', { review: 'reviewed' }],
    ['reviewed with filters', { review: 'reviewed', timeClass: 'bullet', result: 'win' }],
    ['not reviewed', { review: 'unreviewed' }],
    ['not reviewed with time control', { review: 'unreviewed', timeClass: 'blitz', search: 'italian' }],
  ];

  for (const [name, part] of cases) {
    it(`matches the in-memory answer: ${name}`, async () => {
      const f = F(part);
      const want = expected(f).map((g) => g.id);
      expect(await countGames(f)).toBe(want.length);
      expect((await pageGames(f, 0, 1000)).map((g) => g.id)).toEqual(want);
      expect(await allGameIds(f)).toHaveLength(want.length);
      // a page taken from the ids of the one scan is the same page
      const { ids } = await findGames(f);
      if (ids) expect((await pageGames(f, 3, 5, ids)).map((g) => g.id)).toEqual(want.slice(3, 8));
      expect(!!ids).toBe(!!(f.search || f.opponent) || !!name.match(/platform with|not reviewed with|with filters/));
    });
  }

  it('pages without gaps or overlap', async () => {
    const f = F({ timeClass: 'blitz' });
    const want = expected(f).map((g) => g.id);
    const got: string[] = [];
    for (let off = 0; off < want.length; off += 7) got.push(...(await pageGames(f, off, 7)).map((g) => g.id));
    expect(got).toEqual(want);
    expect(await pageGames(f, want.length, 7)).toEqual([]);
  });

  it('pages a search and the reviewed list too', async () => {
    for (const f of [F({ search: 'italian' }), F({ review: 'reviewed' }), F({ review: 'unreviewed' })]) {
      const want = expected(f).map((g) => g.id);
      expect((await pageGames(f, 5, 6)).map((g) => g.id)).toEqual(want.slice(5, 11));
    }
  });

  it('builds the To review queue: unreviewed losses in the 30 days before the newest game', async () => {
    const newest = Date.parse(games.filter((g) => g.myResult).at(-1)!.playedAt);
    const want = games
      .filter((g) => g.myResult === 'loss' && !reviewed.has(g.id) && Date.parse(g.playedAt) >= newest - 30 * DAY)
      .map((g) => g.id)
      .reverse();
    expect(want.length).toBeGreaterThan(0);
    expect((await pageGames(F({ review: 'todo' }), 0, 100)).map((g) => g.id)).toEqual(want);
    expect(await countGames(F({ review: 'todo' }))).toBe(want.length);
    // the filters that the To review page hides don't thin the queue out
    expect(await countGames(F({ review: 'todo', platform: 'lichess', search: 'nobody' }))).toBe(want.length);
  });

  it('counts the queue back from your newest real date, not from one in the future', async () => {
    const wrong = { ...game(200), playedAt: '2099-01-01T00:00:00Z', myResult: 'win' as const };
    const before = await countGames(F({ review: 'todo' }));
    await putGames(db, [wrong]);
    expect(await countGames(F({ review: 'todo' }))).toBe(before);
    expect(reviewQueue(await db.gameFacts.toArray())).toHaveLength(before);
    await deleteGames(db, [wrong.id]);
  });

  it('leaves games that ended after a few moves out of the queue', async () => {
    const before = await countGames(F({ review: 'todo' }));
    // just before the newest loss, so the queue covers the same days
    const at = { playedAt: new Date(T0 + 110 * DAY).toISOString(), myResult: 'loss' as const, moves: ['e4', 'e5'] };
    const mate = { ...game(202), ...at, termination: 'checkmate' as const };
    await putGames(db, [{ ...game(201), ...at }, mate]);
    expect(await countGames(F({ review: 'todo' }))).toBe(before + 1);
    expect((await pageGames(F({ review: 'todo' }), 0, 100)).map((g) => g.id)).toContain(mate.id);
    await deleteGames(db, ['g0201', 'g0202']);
  });

  it('finds the starred games and those with notes, also with other filters', async () => {
    const [a, b, c] = games.slice(-3).map((g) => g.id);
    await db.gameMarks.bulkPut([
      { gameId: a, star: true, note: '', updatedAt: 'x' },
      { gameId: b, star: true, note: 'Castle first', updatedAt: 'x' },
    ]);
    const m0 = { id: 'm0', children: [], game: true };
    const tree = (root: object) => ({ nodes: { m0: root } }) as never;
    await db.annotations.bulkPut([
      { gameId: c, tree: tree({ ...m0, comment: 'A comment' }), shapes: {}, updatedAt: 'x' },
      // a row without anything of the user
      { gameId: a, tree: tree(m0), shapes: {}, updatedAt: 'x' },
    ]);
    const ids = async (f: Partial<GamesFilter>) => (await pageGames(F(f), 0, 100)).map((g) => g.id);
    expect(await ids({ star: 'yes' })).toEqual([b, a]);
    expect(await ids({ notes: 'yes' })).toEqual([c, b]);
    expect(await ids({ star: 'yes', notes: 'yes' })).toEqual([b]);
    expect(await countGames(F({ star: 'yes' }))).toBe(2);
    expect(await allGameIds(F({ star: 'yes', search: 'nobody' }))).toEqual([]);
    await Promise.all([db.gameMarks.clear(), db.annotations.clear()]);
  });

  it('sums up the games against one opponent', async () => {
    const colour = (i: number) => (i % 2 ? ('white' as const) : ('black' as const));
    const mine = [300, 301, 302].map((i) => ({ ...game(i), opponent: 'Rival', myColor: colour(i) }));
    mine.forEach((g, i) => (g.myResult = i ? 'win' : 'loss'));
    await putGames(db, mine);
    const h = (await headToHead('rival', 'all'))!;
    expect(h.all).toMatchObject({ wins: 2, draws: 0, losses: 1 });
    expect(h.all.games).toBe(mine.length);
    expect(h.white.games + h.black.games).toBe(mine.length);
    expect(h.white.games).toBe(mine.filter((g) => g.myColor === 'white').length);
    expect(h.last.id).toBe(mine.at(-1)!.id);
    expect(await headToHead('riv', 'all')).toBeFalsy();
    await deleteGames(
      db,
      mine.map((g) => g.id),
    );
  });

  it('reads accuracies from the review facts, or from the review when it has none yet', async () => {
    const side = (acc: number) => ({ acc });
    const m = { lichess: { w: side(80), b: side(70) } };
    await db.reviewFacts.put({ gameId: 'a', createdAt: '', v: 1, m } as unknown as ReviewFact);
    const scores = { lichess: { white: 60, black: 50 } };
    await db.reviews.bulkPut([
      { gameId: 'a', version: 2, plies: [], scores: {} },
      { gameId: 'b', version: 2, plies: [], scores },
    ] as unknown as StoredReview[]);
    const rows = [
      { id: 'a', myColor: 'black' as const },
      { id: 'b', myColor: 'white' as const },
      { id: 'c', myColor: 'white' as const },
      { id: 'a2' },
    ];
    expect([...(await accuraciesOf(rows, 'lichess'))]).toEqual([
      ['a', 70],
      ['b', 60],
    ]);
  });
});

describe('filters that need another table', () => {
  it('find games by position, by shape and by kind of mistake', async () => {
    const line = (id: string, moves: string) => ({ ...game(200 + Number(id)), id, moves: moves.split(' ') });
    // the same position by two move orders, and another one
    await putGames(db, [line('1', 'd4 Nf6 c4 e6'), line('2', 'c4 e6 d4 Nf6'), line('3', 'd4 d5 c4 e6')]);
    const side = { why: [packWhy({ ply: 3, kind: 'fork', role: 'missed' })], gifts: 0, punished: 0 };
    const m = { lichess: { w: side, b: side } };
    await db.reviewFacts.put({ gameId: '1', createdAt: 'x', v: 1, m } as unknown as ReviewFact);
    await db.gameFacts.update('1', { myColor: 'white' });
    const ids = async (f: Partial<GamesFilter>) => ((await findGames(F(f))).ids ?? []).sort();
    const position = 'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -';
    // before the index has these games there is nothing to find
    await createAnswers(db)({ op: 'fill' });
    expect(await ids({ position })).toEqual(['1', '2']);
    expect(await ids({ position, pattern: 'missed-fork.lichess' })).toEqual(['1']);
    expect(await ids({ pattern: 'allowed-fork.lichess' })).toEqual([]);
    expect(await ids({ position, shape: 'queensEarly' })).toEqual([]);
  });
});
