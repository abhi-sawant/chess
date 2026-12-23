import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, type UsernameEntry } from '../db/schema';
import { detectOpening } from '../openings/detectOpening';
import { extract, extractFiles, splitPgn } from './detect';
import { gameLink } from './gameLink';
import { openImport, runImport } from './importer';
import { importError, onlyOne } from './importError';
import { normalizeGame } from './normalizeGame';
import { readFileText } from './readFile';
import { replayPgn } from './replay';

const pgn = (n: number, tags = '', moves = '1. e4 e5 2. Nf3 Nc6') =>
  `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "Me"]\n[Black "opp${n}"]\n[Result "1-0"]\n${tags}\n\n${moves} 1-0\n`;
const dated = (n: number) => pgn(n, `[UTCDate "2024.01.02"]\n[UTCTime "10:00:${String(n).padStart(2, '0')}"]`);
const item = (text: string) => ({ label: 'x', pgn: text });
const setNames = (value: UsernameEntry[]) => db.settings.put({ key: 'usernames', value });

beforeEach(async () => {
  await Promise.all([db.games.clear(), db.gameFacts.clear(), db.imports.clear(), db.settings.clear()]);
});

describe('normalizeGame', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

  it('refuses a custom start position with or without the SetUp tag', () => {
    const fen = '[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]';
    for (const tags of [fen, `[SetUp "1"]\n${fen}`, fen.replace('FEN', 'Fen'), `[FEN "${START} b KQkq - 0 1"]`])
      expect(() => normalizeGame(pgn(1, tags, '1. e3 Kd7'))).toThrow('Custom start position');
    expect(normalizeGame(pgn(1, `[SetUp "1"]\n[FEN "${START} w KQkq - 0 1"]`)).moves).toHaveLength(4);
  });
});

describe('replayPgn', () => {
  it('gives the moves and the opening that replaying the game again would', () => {
    const real = extract(readFileSync('demo-data.json', 'utf8')).items;
    const some = real.filter((_, i) => i % 40 === 0).map((i) => i.pgn);
    // sloppy notation: missing and wrong check marks, zeros, long form, variations
    const odd = [
      '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7 1-0',
      '1. e2-e4 (1. d4 d5) e5 2. Ng1f3+ Nc6 3. Bf1b5 a6 4. 0-0 Nge7 *',
    ];
    for (const text of [...some, ...odd]) {
      const again = new Chess();
      again.loadPgn(text);
      const read = replayPgn(text);
      expect(read.moves).toEqual(again.history());
      expect(read.opening).toEqual(detectOpening(read.moves));
    }
    expect(replayPgn(odd[0]).moves.at(-1)).toBe('Qxf7#');
  }, 20_000);
});

describe('files', () => {
  it('reads each file on its own, whatever the mix, and names the ones it could not read', () => {
    const month = JSON.stringify({ games: [{ pgn: dated(1), url: 'u1' }, { url: 'u2' }] });
    const got = extractFiles([
      { name: 'a.pgn', text: `${dated(2)}\n\n${dated(3)}` },
      { name: 'b.json', text: month },
      { name: 'c.json', text: '{broken' },
      { name: 'folder', text: new Error('unreadable') },
    ]);
    expect(got.kind).toBe('mixed');
    expect(got.items.map((i) => i.label)).toEqual(['a.pgn: PGN game 1', 'a.pgn: PGN game 2', 'b.json: u1']);
    expect(got.errors).toHaveLength(3);
    expect(got.errors[2]).toBe('folder: unreadable');
    expect(got.errors[1]).toMatch(/^c\.json: That looks like JSON/);
    expect(() =>
      extractFiles([
        { name: 'x', text: '{' },
        { name: 'y', text: ' ' },
      ]),
    ).toThrow(/x: .*y: /);
  });
});

describe('usernames changed while an import runs', () => {
  it('match every game in the end', async () => {
    const session = openImport('pgn', { source: 't' });
    await session.add([item(dated(1))]);
    await setNames([{ platform: 'chesscom', name: 'me' }]); // Settings, half-way
    await session.add([item(dated(2))]);
    const s = await session.finish();
    expect((await db.games.toArray()).map((g) => g.myResult)).toEqual(['win', 'win']);
    expect(s).toMatchObject({ added: 2, unmatched: 0, suggestions: [] });
  });

  it('suggests the player who is in most games', async () => {
    const s = await runImport([1, 2, 3].map(dated).join('\n\n'), { source: 't' });
    expect(s.unmatched).toBe(3);
    expect(s.suggestions[0]).toEqual({ platform: 'chesscom', name: 'Me', count: 3 });
  });

  it('keeps the import history right after every part', async () => {
    const session = openImport('pgn', { source: 't' });
    await session.add([item(dated(1)), item('nonsense')]);
    expect(await db.imports.toArray()).toMatchObject([{ added: 1, failed: 1, rows: [{ reason: 'failed' }] }]);
  });
});

describe('the same game in two files', () => {
  it('tells which game a link is about', () => {
    const same = ['https://www.chess.com/game/live/123', 'https://chess.com/live/game/123?move=4'];
    expect(new Set(same.map(gameLink))).toEqual(new Set(['chesscom/live/123']));
    expect(gameLink('https://www.chess.com/game/daily/123')).toBe('chesscom/daily/123');
    expect(gameLink('https://lichess.org/AbCd1234/black#12')).toBe('lichess/AbCd1234');
    expect(gameLink('https://lichess.org/AbCd1234wxyz')).toBe('lichess/AbCd1234');
    const none = [
      'https://lichess.org',
      'https://lichess.org/analysis',
      'https://lichess.org/study/AbCd1234',
      undefined,
    ];
    expect(none.map(gameLink)).toEqual([undefined, undefined, undefined, undefined]);
    // the id inside some API PGNs is not the one in the address
    expect(gameLink('https://www.chess.com/game/live/2259f5f2-fbd5-11ed')).not.toBe('chesscom/live/2259');
  });

  const link = '[Link "https://www.chess.com/game/live/99"]';
  const synced = `[UTCDate "2024.01.02"]\n[UTCTime "10:00:00"]\n${link}`;

  it('is stored once when the links and moves are equal, in either order', async () => {
    for (const [a, b] of [
      [synced, `[Date "2024.01.02"]\n${link}`],
      [`[Date "2024.01.02"]\n${link}`, synced],
    ]) {
      await Promise.all([db.games.clear(), db.gameFacts.clear()]);
      await runImport(pgn(1, a), { source: 't' });
      const s = await runImport(pgn(1, b), { source: 't' });
      expect(s).toMatchObject({ added: 0, duplicates: 1 });
      expect(s.known[0].detail).toMatch(/same link/);
    }
    // both in one file
    await Promise.all([db.games.clear(), db.gameFacts.clear()]);
    expect(await runImport(`${pgn(1, synced)}\n${pgn(1, link)}`, { source: 't' })).toMatchObject({ added: 1 });
  });

  it('is two games without a link, or when the moves differ', async () => {
    await runImport(pgn(1, synced), { source: 't' });
    await runImport(pgn(1, '[Date "2024.01.02"]'), { source: 't' });
    await runImport(pgn(1, link, '1. e4 e5'), { source: 't' });
    expect(await db.games.count()).toBe(3);
  });
});

describe('a game that is already here', () => {
  it('is found without being replayed, and gets the clocks and ratings it lacked', async () => {
    await setNames([{ platform: 'chesscom', name: 'me' }]);
    const tags = '[UTCDate "2024.01.02"]\n[UTCTime "10:00:01"]\n[TimeControl "600"]';
    await runImport(pgn(1, tags), { source: 't' });
    const rich = pgn(
      1,
      `${tags}\n[WhiteElo "1500"]\n[BlackElo "1400"]`,
      '1. e4 {[%clk 0:09:59]} e5 {[%clk 0:09:58]} 2. Nf3 Nc6',
    );
    const s = await runImport(rich, { source: 't' });
    expect(s).toMatchObject({ added: 0, duplicates: 1, updated: 1, finished: true });
    const [g] = await db.games.toArray();
    expect(g).toMatchObject({ whiteElo: 1500, myRating: 1500, oppRating: 1400, pgn: rich.trim() });
    expect((await db.gameFacts.toArray())[0].clk).toBeDefined();
    // the poorer copy takes nothing away, and nothing is written twice
    expect((await runImport(pgn(1, tags), { source: 't' })).updated).toBeUndefined();
    expect((await runImport(rich, { source: 't' })).updated).toBeUndefined();
    expect((await db.games.toArray())[0].whiteElo).toBe(1500);
  });

  it('keeps a PGN with comments of its own', async () => {
    const noted = pgn(1, '', '1. e4 {My favourite} e5 2. Nf3 Nc6');
    await runImport(noted, { source: 't' });
    await runImport(pgn(1, '', '1. e4 {[%clk 0:09:59]} e5 2. Nf3 Nc6'), { source: 't' });
    expect((await db.games.toArray())[0].pgn).toContain('favourite');
  });

  it('takes the PGN with comments when the stored one has none', async () => {
    await runImport(pgn(1, '', '1. e4 {[%clk 0:09:59]} e5 2. Nf3 Nc6'), { source: 't' });
    // without the clocks something would be lost
    await runImport(pgn(1, '', '1. e4 {Mine} e5 2. Nf3 Nc6'), { source: 't' });
    expect((await db.games.toArray())[0].pgn).not.toContain('Mine');
    const noted = pgn(1, '', '1. e4 {[%clk 0:09:59] Mine} e5 2. Nf3 Nc6');
    expect((await runImport(noted, { source: 't' })).updated).toBe(1);
    expect((await db.games.toArray())[0].pgn).toContain('Mine');
    expect((await runImport(noted, { source: 't' })).updated).toBeUndefined();
  });

  it('keeps a PGN with variations or marked moves', async () => {
    for (const [n, moves] of ['1. e4 (1. d4 d5) e5 2. Nf3 Nc6', '1. e4 $1 e5 2. Nf3! Nc6'].entries()) {
      const noted = pgn(n, '', moves);
      await runImport(noted, { source: 't' });
      const s = await runImport(pgn(n, '', '1. e4 {[%clk 0:09:59]} e5 2. Nf3 Nc6'), { source: 't' });
      expect(s.updated).toBeUndefined();
      expect((await db.games.toArray()).some((g) => g.pgn === noted.trim())).toBe(true);
    }
  });

  it('is stored once when two imports add it at the same moment', async () => {
    const text = [1, 2, 3].map(dated).join('\n');
    const both = await Promise.all([runImport(text, { source: 'a' }), runImport(text, { source: 'b' })]);
    expect(both.map((s) => s.added).sort()).toEqual([0, 3]);
    expect(await db.games.count()).toBe(3);
  });
});

describe('games that are left out', () => {
  it('counts variants and unfinished games apart from unreadable ones, by the players', async () => {
    const s = await runImport(
      [
        dated(1),
        pgn(2, '[Variant "Chess960"]\n[UTCDate "2024.01.02"]'),
        pgn(3).replaceAll('1-0', '*'),
        pgn(4, '', '1. e4 e5 2. Qxf7'),
      ].join('\n'),
      { source: 't' },
    );
    expect(s).toMatchObject({ added: 1, skipped: 2, failed: 1 });
    expect(s.rows.map((r) => [r.label, r.reason])).toEqual([
      [expect.stringMatching(/^Me vs opp2, .*2024/), 'skipped'],
      ['Me vs opp3', 'skipped'],
      ['Me vs opp4', 'failed'],
    ]);
    expect(s.rows[2].detail).toBe('The move "Qxf7" is not possible there');
  });

  it('are the only rows kept in the history', async () => {
    await runImport(dated(1), { source: 't' });
    const s = await runImport(`${dated(1)}\n${pgn(2).replaceAll('1-0', '*')}`, { source: 't' });
    expect(s.known).toHaveLength(1);
    expect((await db.imports.toArray()).at(-1)!.rows.map((r) => r.reason)).toEqual(['skipped']);
  });

  it('says plainly that a text is no PGN', () => {
    expect(() => extract('Hello, here are my games')).toThrow(/not a PGN/);
    expect(extract('e4 e5 Nf3').items).toHaveLength(1);
  });

  it('takes the result at the end of the moves when there is no tag', () => {
    expect(normalizeGame('1. e4 e5 2. Nf3 {fine} 0-1').result).toBe('0-1');
    expect(() => normalizeGame('1. e4 e5 2. Nf3')).toThrow(/no result/);
    expect(() => normalizeGame('[Result "*"]\n\n1. e4 e5 *')).toThrow(/no result/);
  });
});

describe('splitPgn', () => {
  it('starts a game at any tag that follows moves', () => {
    const noEvent = (n: number) => `[White "a${n}"]\n[Black "b"]\n[Result "1-0"]\n\n1. e4 {a\n[%clk 0:01:00]} e5 1-0\n`;
    expect(splitPgn(noEvent(1) + noEvent(2) + noEvent(3))).toHaveLength(3);
    expect(splitPgn(`${noEvent(1)}\n${dated(1)}\n${dated(2)}`)).toHaveLength(3);
    expect(splitPgn(`[Event "x"]\n[Site "y"]\n[Event "z"]\n\n1. e4 *`)).toHaveLength(2);
    expect(splitPgn(' ')).toEqual([]);
  });
  it('keeps the tags of one game together, whatever is written between them', () => {
    for (const odd of ['; exported by a tool', '% x', '[White-Team "x"]', ' [Round "1.2"]', '[Annotator "long\nname"]'])
      expect(splitPgn(dated(1).replace('[Site', `${odd}\n[Site`))).toHaveLength(1);
    expect(splitPgn(`; my games\n${dated(1)}`)).toHaveLength(1);
  });
});

describe('when something goes wrong', () => {
  it('keeps the counts so far and the reason in the history', async () => {
    const session = openImport('pgn', { source: 't' });
    await session.add([item(dated(1))]);
    expect((await db.imports.toArray())[0].finished).toBe(false);
    const full = Object.assign(new Error('x'), { name: 'QuotaExceededError' });
    const spy = vi.spyOn(db.games, 'bulkAdd').mockRejectedValueOnce(full);
    await expect(session.add([item(dated(2))])).rejects.toThrow();
    spy.mockRestore();
    const [log] = await db.imports.toArray();
    expect(log).toMatchObject({ added: 1, finished: false });
    expect(log.error).toMatch(/storage is full/);
    expect(importError(new Error('No such player'))).toBe('No such player');
  });

  it('unpacks gzip files and names the ones it cannot read', async () => {
    const packed = await new Response(
      new Blob([dated(1)]).stream().pipeThrough(new CompressionStream('gzip')),
    ).arrayBuffer();
    expect(await readFileText(new Blob([packed]))).toBe(dated(1));
    expect(String(await readFileText(new Blob([packed.slice(0, 40)])))).toMatch(/damaged/);
    expect(await readFileText(new Blob(['PK..']))).toBeInstanceOf(Error);
    expect(await readFileText(new Blob(['1. e4']))).toBe('1. e4');
  });

  it('lets only one tab import at a time', async () => {
    if (!('locks' in navigator)) return;
    let end = () => {};
    const first = onlyOne(() => new Promise<void>((r) => (end = r)));
    await expect(onlyOne(async () => 1, 30)).rejects.toThrow(/Another tab/);
    end();
    await first;
    expect(await onlyOne(async () => 2)).toBe(2);
  });
});
