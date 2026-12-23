import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackup } from '../backup';
import { db } from '../db/schema';
import { CHESSCOM_API } from './chesscom';
import { SCOUT_GAMES, SCOUT_MONTHS, scoutPlayer } from './scout';

const pgn = (site: string, day: string, n: number, white: string, black: string, result: string) =>
  `[Event "Live Chess"]\n[Site "${site}"]\n[White "${white}"]\n[Black "${black}"]\n[Result "${result}"]\n[UTCDate "${day}"]\n[UTCTime "10:${String(n % 60).padStart(2, '0')}:00"]\n[WhiteElo "1500"]\n[BlackElo "1490"]\n[TimeControl "300"]\n\n1. e4 c5 2. Nf3 d6 ${result}\n`;
const apiGame = (month: string, n: number, rules = 'chess') => ({
  url: `https://www.chess.com/game/live/${month}-${n}`,
  pgn: pgn('Chess.com', `${month.replace('/', '.')}.05`, n, n % 2 ? 'Rival' : 'x', n % 2 ? 'x' : 'Rival', '1-0'),
  time_class: 'blitz',
  rules,
});
const noSleep = async () => {};

function site(months: Record<string, unknown[]>) {
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url.replace(CHESSCOM_API, ''));
    const month = /games\/(\d{4}\/\d{2})$/.exec(url)?.[1];
    if (month) return new Response(JSON.stringify({ games: months[month] }));
    return new Response(
      JSON.stringify({ archives: Object.keys(months).map((m) => `${CHESSCOM_API}rival/games/${m}`) }),
    );
  };
  return { calls, fetch, sleep: noSleep };
}

beforeEach(async () => {
  await db.scouts.clear();
});

describe('scouting a player', () => {
  it("keeps the newest games from that player's side, apart from everything else", async () => {
    const s = site({
      '2026/10': [apiGame('2026/10', 1)],
      '2026/11': [apiGame('2026/11', 1), apiGame('2026/11', 2), apiGame('2026/11', 3, 'chess960')],
    });
    const row = await scoutPlayer(db, 'chesscom', ' @RIVAL ', s);
    expect(row).toMatchObject({ id: 'chesscom:rival', name: 'Rival' });
    expect(row.games.map((g) => [g.playedAt.slice(0, 7), g.myColor, g.myResult, g.opponent])).toEqual([
      ['2026-11', 'black', 'loss', 'x'],
      ['2026-11', 'white', 'win', 'x'],
      ['2026-10', 'white', 'win', 'x'],
    ]);
    expect(row.games[0].opening.family).toBe('Sicilian Defense');
    expect(s.calls).toEqual(['rival/games/archives', 'rival/games/2026/11', 'rival/games/2026/10']);

    expect(await db.scouts.get('chesscom:rival')).toEqual(row);
    const others = db.tables.filter((t) => t.name !== 'scouts');
    expect((await Promise.all(others.map((t) => t.count()))).every((n) => n === 0)).toBe(true);
    expect(await (await buildBackup()).text()).not.toMatch(/rival/i);
  });

  it('stops when it has enough games, and after a few months', async () => {
    const many = Array.from({ length: SCOUT_GAMES + 5 }, (_, i) => apiGame('2026/11', i));
    const busy = site({ '2026/10': [apiGame('2026/10', 1)], '2026/11': many });
    expect((await scoutPlayer(db, 'chesscom', 'rival', busy)).games).toHaveLength(SCOUT_GAMES);
    expect(busy.calls).toHaveLength(2);
    const months = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`2026/0${i + 1}`, [apiGame(`2026/0${i + 1}`, 1)]]),
    );
    const quiet = site(months);
    expect((await scoutPlayer(db, 'chesscom', 'rival', quiet)).games).toHaveLength(SCOUT_MONTHS);
  });

  it('asks Lichess for the newest games only, with the token', async () => {
    let asked: { url: URL; auth?: string } | undefined;
    const row = await scoutPlayer(db, 'lichess', 'Rival', {
      token: 'lip_x',
      fetch: async (url, init) => {
        asked = { url: new URL(url), auth: (init?.headers as Record<string, string>).Authorization };
        const game = { id: 'a', createdAt: 1, pgn: pgn('https://lichess.org/a', '2026.11.05', 1, 'rival', 'x', '0-1') };
        return new Response(JSON.stringify(game));
      },
    });
    expect(row.games).toMatchObject([{ myColor: 'white', myResult: 'loss' }]);
    expect(asked!.auth).toBe('Bearer lip_x');
    expect(Object.fromEntries(asked!.url.searchParams)).toMatchObject({ max: String(SCOUT_GAMES), sort: 'dateDesc' });
  });

  it('keeps the last download when a new one fails or finds nothing', async () => {
    const old = await scoutPlayer(db, 'chesscom', 'rival', site({ '2026/11': [apiGame('2026/11', 1)] }));
    await expect(scoutPlayer(db, 'chesscom', 'rival', site({}))).rejects.toThrow('no finished games');
    await expect(
      scoutPlayer(db, 'chesscom', 'rival', { fetch: () => Promise.reject(new TypeError()), sleep: noSleep }),
    ).rejects.toMatchObject({ kind: 'network' });
    await expect(scoutPlayer(db, 'chesscom', 'bad name')).rejects.toMatchObject({ kind: 'invalid' });
    expect(await db.scouts.toArray()).toEqual([old]);
  });
});
