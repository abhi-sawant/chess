import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/schema';
import { extract } from './detect';
import { runImport } from './importer';
import { timeClassFromControl } from './gameTags';
import { normalizeGame } from './normalizeGame';
import { detectOpening } from '../openings/detectOpening';

const SAMPLE_API = {
  url: 'https://www.chess.com/game/live/78852028355',
  pgn: '[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2023.05.26"]\n[Round "-"]\n[White "uknowmonu"]\n[Black "dumbassmove123"]\n[Result "1-0"]\n[UTCDate "2023.05.26"]\n[UTCTime "14:54:16"]\n[WhiteElo "939"]\n[BlackElo "712"]\n[TimeControl "600"]\n[Termination "uknowmonu won by resignation"]\n[Link "https://www.chess.com/game/live/2259f5f2-fbd5-11ed-921f-6cfe544c0428"]\n\n1. e4 {[%clk 0:09:57.8]} 1... e5 {[%clk 0:09:59.1]} 2. Nf3 {[%clk 0:09:56]} 2... Bc5 {[%clk 0:09:57]} 3. Nc3 {[%clk 0:09:49.5]} 3... Nh6 {[%clk 0:09:55.1]} 4. d3 {[%clk 0:09:43.7]} 4... Qf6 {[%clk 0:09:50]} 1-0\n',
  time_class: 'rapid',
  rules: 'chess',
  eco: 'https://www.chess.com/openings/Vienna-Game-Anderssen-Defense-3.Nf3',
  white: { rating: 939, result: 'win', username: 'uknowmonu' },
  black: { rating: 712, result: 'resigned', username: 'dumbassmove123' },
};

beforeEach(async () => {
  await db.games.clear();
  await db.imports.clear();
});

describe('normalizeGame', () => {
  it('reads a Chess.com API game', () => {
    const g = normalizeGame(SAMPLE_API.pgn, SAMPLE_API);
    expect(g.platform).toBe('chesscom');
    expect(g.timeClass).toBe('rapid');
    expect(g.result).toBe('1-0');
    expect(g.termination).toBe('resignation');
    // Lichess names this line differently from Chess.com's "Vienna Game Anderssen Defense".
    expect(g.opening.family).toBe("King's Pawn Game");
    expect(g.sourceOpening).toBe('Vienna Game Anderssen Defense');
  });
  it('gives the same id for the API form and the bare PGN', () => {
    expect(normalizeGame(SAMPLE_API.pgn, SAMPLE_API).id).toBe(normalizeGame(SAMPLE_API.pgn).id);
  });
  it('maps time controls', () => {
    expect(timeClassFromControl('60')).toBe('bullet');
    expect(timeClassFromControl('180+2')).toBe('blitz');
    expect(timeClassFromControl('600')).toBe('rapid');
    expect(timeClassFromControl('1/86400')).toBe('daily');
  });
});

describe('detectOpening', () => {
  it('finds the same opening through a transposition', () => {
    const a = detectOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
    const b = detectOpening(['Nf3', 'Nc6', 'e4', 'e5', 'Bc4', 'Bc5']);
    expect(a.family).toBe('Italian Game');
    expect(b.family).toBe('Italian Game');
  });
});

describe('extract', () => {
  it('detects the three shapes', () => {
    expect(extract(SAMPLE_API.pgn).kind).toBe('pgn');
    expect(extract(JSON.stringify({ games: [SAMPLE_API] })).kind).toBe('chesscom-month');
    expect(
      extract(JSON.stringify({ 'https://api.chess.com/pub/player/x/games/2023/05': { games: [SAMPLE_API] } })).kind,
    ).toBe('chesscom-bulk');
  });
});

describe('real data', () => {
  it('imports games-data.json, then dedupes a re-import and a single PGN', async () => {
    const text = readFileSync('games-data.json', 'utf8');
    const usernames = [{ platform: 'chesscom' as const, name: 'uknowmonu' }];
    const first = await runImport(text, { source: 'games-data.json', usernames });
    const all = await db.games.toArray();
    const count = (r: string) => all.filter((g) => g.myResult === r).length;
    console.log('first', {
      added: first.added,
      dup: first.duplicates,
      failed: first.failed,
      unmatched: first.unmatched,
      win: count('win'),
      loss: count('loss'),
      draw: count('draw'),
    });
    expect(first.added + first.duplicates + first.failed).toBe(2423);

    const again = await runImport(text, { source: 'games-data.json', usernames });
    expect(again.added).toBe(0);

    const before = await db.games.count();
    const firstPgn = Object.values(JSON.parse(text) as Record<string, { games: { pgn: string }[] }>)[0].games[0].pgn;
    const single = await runImport(firstPgn, { source: 'paste', usernames });
    expect(single.added).toBe(0);
    expect(await db.games.count()).toBe(before);

    // agreement between detected opening family and Chess.com's own, by first word pair
    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z ]/g, '')
        .split(' ')
        .slice(0, 2)
        .join(' ');
    const withSrc = all.filter((g) => g.sourceOpening);
    const agree = withSrc.filter((g) => norm(g.opening.family) === norm(g.sourceOpening!)).length;
    console.log(
      'opening agreement',
      agree,
      '/',
      withSrc.length,
      'unclassified',
      all.filter((g) => g.opening.name === 'Unclassified').length,
    );
  }, 120000);
});
