import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, type UsernameEntry } from '../db/schema';
import { detectOpening } from '../openings/detectOpening';
import { extract, extractFiles } from './detect';
import { gameLink } from './gameLink';
import { openImport, runImport } from './importer';
import { normalizeGame } from './normalizeGame';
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
  });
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
      expect(s.rows[0].detail).toMatch(/same link/);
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
