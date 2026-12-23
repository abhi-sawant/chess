import 'fake-indexeddb/auto';
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { putGames, putReviews } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import type { Analyser } from '../engine/uci';
import { analyzeGame, gameFens } from '../review/analyzeGame';
import { phaseOf } from '../review/phases';
import type { PlyAnalysis } from '../review/types';
import { decodeRow, decodeShard, encodeRow, parseCsvLine, rng32, type PuzzleMeta, type ShardInfo } from './codec';
import { buildReview } from '../review/buildReview';
import { REVIEW_METHODS } from '../review/methods';
import { buildMyPuzzles, puzzlesFromGame, type MineCache } from './fromGames';
import { glickoUpdate, ratePuzzle, DEFAULT_GLICKO } from './glicko';
import { APART, fitsMine, pickMine } from './mine';
import { chooseFrom, missingFor, pickPuzzle, preferOnDevice, shardOrder, solverColor } from './picker';
import {
  comboBonus,
  newRun,
  parseRunId,
  remainingMs,
  resumeRun,
  runPath,
  runReducer,
  toRun,
  type RunEvent,
  type RunState,
} from './run';
import { finishedState, giveUp, playMove, playReply, retry, solutionFens, startSolve } from './solve';
import { expectedScore, inScope, performance, ratingSeries, strengths, summary, themeStats } from './stats';
import { closeOpenRuns, dailyAttempt, saveRun } from './store';
import { yourOpenings } from './themes';
import type { Puzzle, PuzzleAttempt } from './types';

const CSV =
  '00008,r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24,f2g3 e6e7 b2b1 b3c1 b1c1 h6c1,1913,75,94,6230,crushing hangingPiece long middlegame,https://lichess.org/787zsVup/black#47,';

const puzzle = (over: Partial<Puzzle>): Puzzle => ({
  id: 'x',
  fen: '',
  moves: [],
  rating: 1500,
  rd: 80,
  popularity: 90,
  plays: 100,
  themes: [],
  openings: [],
  source: 'lichess',
  ...over,
});

/** A random game with three random engine lines per position. */
function randomReviewed(rand: () => number, length: number): { moves: string[]; plies: PlyAnalysis[] } {
  const chess = new Chess();
  const moves: string[] = [];
  const plies: PlyAnalysis[] = [];
  for (let i = 0; i <= length; i++) {
    const legal = chess.moves({ verbose: true });
    const lines = [0, 1, 2].flatMap((k) => {
      const m = legal[Math.floor(rand() * legal.length)];
      const cp = Math.round(rand() * 500 - 250);
      return m ? [{ multipv: k + 1, depth: 8, cp, pv: [m.from + m.to + (m.promotion ?? '')] }] : [];
    });
    plies.push(lines.length ? { fen: chess.fen(), lines } : { fen: chess.fen(), lines, terminalWhiteWin: 50 });
    if (!legal.length || i === length) break;
    moves.push(chess.move(legal[Math.floor(rand() * legal.length)].san).san);
  }
  return { moves, plies };
}

describe('codec', () => {
  it('parses a lichess CSV row and round-trips through the shard format', () => {
    const p = parseCsvLine(CSV)!;
    expect(p.id).toBe('00008');
    expect(p.themes).toEqual(['crushing', 'hangingPiece', 'long', 'middlegame']);
    const themes: string[] = [];
    const openings: string[] = [];
    const ix = (l: string[]) => (k: string) => (l.includes(k) ? l.indexOf(k) : l.push(k) - 1);
    const row = encodeRow(p, ix(themes), ix(openings));
    const back = decodeRow(row, { themes, openings });
    expect(back).toMatchObject({
      id: '00008',
      fen: p.fen,
      rating: 1913,
      rd: 75,
      popularity: 94,
      plays: 6230,
      themes: p.themes,
      openings: [],
    });
    expect(back.moves).toHaveLength(6);
    expect(back.gameUrl).toBe('https://lichess.org/787zsVup/black#47');
    expect(decodeShard(`${row}\n${row}\n`, { themes, openings })).toHaveLength(2);
  });
  it('skips the header', () =>
    expect(
      parseCsvLine('PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags'),
    ).toBeNull());
});

describe('solve', () => {
  it('auto-plays the setup move and walks a multi-move line', () => {
    const p = {
      ...puzzle({ id: '00008' }),
      ...parseCsvLine(CSV)!,
      moves: parseCsvLine(CSV)!.moves.split(' '),
      source: 'lichess' as const,
      gameUrl: undefined,
    };
    let s = startSolve(p);
    expect(s.color).toBe('w');
    expect(s.last).toBe('f2g3');
    let r = playMove(s, 'e6e7');
    expect(r.result).toBe('correct');
    expect(r.state.pending).toBe('b2b1');
    s = playReply(r.state);
    r = playMove(s, 'b3c1');
    s = playReply(r.state);
    r = playMove(s, 'h6c1');
    expect(r.result).toBe('solved');
    expect(r.state.failed).toBe(false);
    expect(solutionFens(p)).toHaveLength(6);
  });
  const twoMates = puzzle({ fen: '6k1/5ppp/8/8/8/8/5PPP/RR4K1 b - - 0 1', moves: ['g8h8', 'a1a8'] });
  it('accepts any checkmate', () => {
    expect(playMove(startSolve(twoMates), 'b1b8').result).toBe('solved');
  });
  it('rejects a wrong move, then allows a retry', () => {
    const w = playMove(startSolve(twoMates), 'g1f1');
    expect(w.result).toBe('wrong');
    expect(w.state.failed).toBe(true);
    const again = playMove(retry(w.state), 'a1a8');
    expect(again.result).toBe('solved');
    expect(again.state.failed).toBe(true);
  });
  it('requires the right promotion piece', () => {
    const p = puzzle({ fen: '8/P5k1/8/8/8/8/6K1/8 b - - 0 1', moves: ['g7f7', 'a7a8q'] });
    expect(playMove(startSolve(p), 'a7a8n').result).toBe('wrong');
    expect(playMove(startSolve(p), 'a7a8q').result).toBe('solved');
  });
  it('accepts alsoOk moves on the last move and gives up to the end', () => {
    const p = puzzle({ fen: '8/P5k1/8/8/8/8/6K1/8 b - - 0 1', moves: ['g7f7', 'a7a8q'], alsoOk: ['a7a8r'] });
    expect(playMove(startSolve(p), 'a7a8r').result).toBe('solved');
    const g = giveUp(startSolve(p));
    expect(g.status).toBe('solved');
    expect(g.failed).toBe(true);
  });
  it('opens a puzzle that is over', () => {
    const s = finishedState(twoMates, false);
    expect(s).toMatchObject({ status: 'solved', failed: false, color: 'w', ply: twoMates.moves.length });
    expect(s.fen).toBe(giveUp(startSolve(twoMates)).fen);
  });
  it('knows the solver colour from the FEN', () => expect(solverColor(twoMates)).toBe('w'));
});

describe('glicko-2', () => {
  it("matches Glickman's worked example", () => {
    const r = glickoUpdate(
      { rating: 1500, rd: 200, vol: 0.06, games: 0 },
      [
        { rating: 1400, rd: 30, score: 1 },
        { rating: 1550, rd: 100, score: 0 },
        { rating: 1700, rd: 300, score: 0 },
      ],
      0.5,
    );
    expect(r.rating).toBeCloseTo(1464.06, 1);
    expect(r.rd).toBeCloseTo(151.52, 1);
    expect(r.vol).toBeCloseTo(0.05999, 4);
  });
  it('goes up on a solve and down on a fail', () => {
    expect(ratePuzzle(DEFAULT_GLICKO, { rating: 1500, rd: 80 }, true).rating).toBeGreaterThan(1500);
    expect(ratePuzzle(DEFAULT_GLICKO, { rating: 1500, rd: 80 }, false).rating).toBeLessThan(1500);
  });
});

describe('picker', () => {
  const themes = ['fork', 'pin'];
  const meta: PuzzleMeta = {
    version: 1,
    builtAt: '',
    source: '',
    total: 300,
    themes,
    openings: ['Italian_Game'],
    families: [0],
    shards: [
      { file: 'a', band: 1000, count: 100, themes: { 0: 100 }, openings: {} },
      { file: 'b', band: 1500, count: 100, themes: { 0: 50, 1: 50 }, openings: { 0: 10 } },
      { file: 'c', band: 2000, count: 100, themes: { 1: 100 }, openings: {} },
    ] as ShardInfo[],
  };
  const data: Record<string, Puzzle[]> = {
    a: Array.from({ length: 5 }, (_, i) =>
      puzzle({ id: `a${i}`, rating: 1010 + i, themes: ['fork'], fen: '8/8/8/8/8/8/8/8 b - - 0 1' }),
    ),
    b: [
      puzzle({ id: 'b0', rating: 1520, themes: ['pin'], openings: ['Italian_Game'], fen: '8/8/8/8/8/8/8/8 w - - 0 1' }),
      puzzle({ id: 'b1', rating: 1530, themes: ['fork'], fen: '8/8/8/8/8/8/8/8 b - - 0 1' }),
    ],
    c: [puzzle({ id: 'c0', rating: 2010, themes: ['pin'] })],
  };
  const load = async (f: string) => data[f];
  const rand = rng32(1);

  it('only considers shards holding the theme, nearest band first in the window', () => {
    expect(shardOrder(meta, 'pin', 2000, rand, 1).map((s) => s.file)).toEqual(['c']);
    expect(
      shardOrder(meta, 'fork', 1000, rand, 1000)
        .map((s) => s.file)
        .sort(),
    ).toEqual(['a', 'b']);
    expect(shardOrder(meta, 'nothing', 1500, rand)).toEqual([]);
  });
  it('picks a matching, unseen puzzle near the target', async () => {
    const p = await pickPuzzle(meta, load, { angle: 'pin', target: 1500, exclude: new Set(), rand });
    expect(p?.id).toBe('b0');
    const q = await pickPuzzle(meta, load, { angle: 'opening:Italian_Game', target: 1500, exclude: new Set(), rand });
    expect(q?.id).toBe('b0');
  });
  it('widens when the target band has nothing unseen', async () => {
    const p = await pickPuzzle(meta, load, { angle: 'pin', target: 1500, exclude: new Set(['b0']), rand });
    expect(p?.id).toBe('c0');
  });
  it('filters by colour and excludes seen ids', () => {
    expect(chooseFrom(data.b, { angle: 'mix', target: 1500, exclude: new Set(), rand, color: 'w' })?.id).toBe('b1');
    expect(
      chooseFrom(data.a, { angle: 'fork', target: 1000, exclude: new Set(data.a.map((p) => p.id)), rand }),
    ).toBeUndefined();
  });
});

describe('picker: files on the device first', () => {
  const shard = (band: number, i: number) =>
    ({ file: `${band}-${i}`, band, count: 1000, themes: { 0: 1 }, openings: {} }) as unknown as ShardInfo;
  const bands = [1300, 1350, 1400, 1450, 1500, 1550, 1600, 1650];
  const meta = {
    themes: ['rare'],
    openings: [],
    shards: bands.flatMap((b) => Array.from({ length: 5 }, (_, i) => shard(b, i))),
  } as unknown as PuzzleMeta;
  /** a device that keeps every file it downloads; each file holds 1000 puzzles of its band */
  const device = () => {
    const saved = new Set<string>();
    const load = async (f: string) => {
      saved.add(f);
      const band = Number(f.split('-')[0]);
      return Array.from({ length: 1000 }, (_, i) => puzzle({ id: `${f}-${i}`, rating: band + (i % 50) }));
    };
    return { saved, load, here: () => ({ loaded: new Set<string>(), saved }) };
  };

  it('trains on a few files instead of a new one for almost every puzzle', async () => {
    const d = device();
    const rand = rng32(5);
    const exclude = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const o = { angle: 'mix', target: 1525, exclude, rand };
      const p = (await pickPuzzle(meta, d.load, o, d.here()))!;
      expect(Math.abs(p.rating - 1525)).toBeLessThanOrEqual(100);
      exclude.add(p.id);
    }
    expect(d.saved.size).toBeGreaterThan(1); // still a new one now and then
    expect(d.saved.size).toBeLessThan(10);
  });

  it('gets a new file when the target has moved away or the ones here are used up', () => {
    const order = [shard(1600, 0), shard(1400, 0), shard(1500, 0)];
    const o = { target: 1525, rand: () => 0.5 };
    const first = (saved: string[], sparing = false) =>
      preferOnDevice(order, { loaded: new Set(), saved: new Set(saved) }, { ...o, sparing })[0].file;
    expect(first(['1500-0'])).toBe('1500-0');
    expect(first(['1400-0'])).toBe('1600-0');
    // a run takes anything in the window
    expect(first(['1400-0'], true)).toBe('1400-0');
    // unpacked but not saved (no room, or a browser that keeps no files): still no download
    const noSave = { loaded: new Set(['1500-0']), saved: new Set<string>() };
    expect(preferOnDevice(order, noSave, o)[0].file).toBe('1500-0');
    // for a rare theme the window is wider, and so is what counts as near
    const wide = preferOnDevice([shard(1300, 0), shard(1650, 0)], { loaded: new Set(), saved: new Set(['1650-0']) }, o);
    expect(wide[0].file).toBe('1650-0');
  });

  it('lists what a run still has to download', () => {
    const targets = [1325, 1425, 1525];
    expect(missingFor(meta, targets, new Set())).toEqual(['1300-0', '1500-0']);
    expect(missingFor(meta, targets, new Set(['1350-3', '1450-2']))).toEqual([]);
  });
});

describe('choosing among my puzzles', () => {
  const mine = Array.from({ length: 12 }, (_, i) =>
    puzzle({
      id: `g-${i}`,
      gameId: `game${Math.floor(i / 4)}`,
      themes: ['mine', i % 2 ? 'blunder' : 'mistake', 'endgame'],
    }),
  );
  it('goes to another game while one has puzzles left, and starts over when all were tried', () => {
    const rand = rng32(2);
    const tried = new Set<string>();
    const games: (string | undefined)[] = [];
    let last: string | undefined;
    for (let i = 0; i < 12; i++) {
      const p = pickMine(mine, { tried, recent: games.slice(-1), last, rand })!;
      expect(tried.has(p.id)).toBe(false);
      if (i < 9) expect(p.gameId).not.toBe(games.at(-1));
      tried.add(p.id);
      games.push(p.gameId);
      last = p.id;
    }
    for (let i = 0; i < 20; i++)
      expect(pickMine(mine, { tried, recent: ['game0', 'game1', 'game2'], last, rand })?.id).not.toBe(last);
    expect(pickMine([], { tried, recent: [] })).toBeUndefined();
    expect(APART).toBeGreaterThan(1);
  });
  it('filters by kind and phase', () => {
    expect(mine.filter((p) => fitsMine(p, { kind: 'blunder', phase: 'all' }))).toHaveLength(6);
    expect(mine.filter((p) => fitsMine(p, { kind: 'all', phase: 'opening' }))).toHaveLength(0);
  });
});

describe('your openings', () => {
  it('ranks the families you play by games and keeps those with puzzles', () => {
    const played = ["King's Pawn Game", 'Italian Game', "King's Pawn Game", 'London System, with Bd3', 'Unclassified'];
    expect(yourOpenings(played, ['Kings_Pawn_Game', 'London_System', 'Italian_Game'], 2)).toEqual([
      { tag: 'Kings_Pawn_Game', games: 2 },
      { tag: 'Italian_Game', games: 1 },
    ]);
  });
});

describe('daily puzzle', () => {
  it("finds today's first try, by the local day", async () => {
    const db = new ChessDB('daily-test');
    const now = new Date(2026, 2, 5, 14);
    const at = (d: number, h: number) => new Date(2026, 2, d, h).toISOString();
    const a = {
      puzzleId: 'p',
      solved: false,
      hinted: false,
      ms: 1,
      puzzleRating: 1,
      themes: [],
      fen: '',
      firstMove: '',
    };
    await db.puzzleAttempts.bulkAdd([
      { ...a, mode: 'daily', at: at(4, 23) },
      { ...a, mode: 'casual', at: at(5, 0) },
    ]);
    expect(await dailyAttempt(db, now)).toBeUndefined();
    await db.puzzleAttempts.bulkAdd([
      { ...a, mode: 'daily', at: at(5, 13), solved: true },
      { ...a, mode: 'daily', at: at(5, 1) },
    ]);
    expect(await dailyAttempt(db, now)).toMatchObject({ at: at(5, 1), solved: false });
    // yesterday's puzzle finished after midnight is not a try at today's
    await db.puzzleAttempts.add({ ...a, puzzleId: 'today', mode: 'daily', at: at(5, 13) });
    expect(await dailyAttempt(db, now, 'today')).toMatchObject({ puzzleId: 'today', at: at(5, 13) });
    expect(await dailyAttempt(db, now, 'other')).toBeUndefined();
    db.close();
  });
});

describe('runs', () => {
  const play = (s: RunState, es: RunEvent[]) => es.reduce(runReducer, s);
  it('storm: combo bonuses and wrong-move penalty', () => {
    expect([5, 12, 20, 30, 40, 41].map(comboBonus)).toEqual([3000, 5000, 7000, 10_000, 10_000, 0]);
    let s = play(
      newRun('storm'),
      Array.from({ length: 5 }, (_, i) => ({ type: 'move' as const, now: 1000 + i })),
    );
    expect(remainingMs(s, 1004)).toBe(180_000 + 3000 - 4);
    s = runReducer(s, { type: 'wrong', now: 2000, id: 'p', rating: 900 });
    expect(s.combo).toBe(0);
    expect(remainingMs(s, 2000)).toBe(180_000 + 3000 - 10_000 - 1000);
    expect(s.over).toBe(false);
  });
  it('storm ends when the clock runs out', () => {
    const s = play(newRun('storm'), [
      { type: 'move', now: 0 },
      { type: 'tick', now: 180_001 },
    ]);
    expect(s.over).toBe(true);
    expect(remainingMs(s, 999_999)).toBe(0);
  });
  it('the clock stands still while a puzzle loads', () => {
    let s = play(newRun('storm'), [
      { type: 'wait', now: 0 }, // before the first move there is no clock yet
      { type: 'go', now: 500 },
      { type: 'move', now: 1000 },
      { type: 'wait', now: 11_000 },
      { type: 'tick', now: 400_000 },
    ]);
    expect(s.over).toBe(false);
    expect(remainingMs(s, 400_000)).toBe(170_000);
    s = play(s, [
      { type: 'wait', now: 401_000 }, // asked for again after a failure
      { type: 'go', now: 411_000 },
    ]);
    expect(remainingMs(s, 412_000)).toBe(169_000);
    expect(toRun(s, 't', 412_000).ms).toBe(11_000);
    // time was already up when the wait began
    const late = play(newRun('storm'), [
      { type: 'move', now: 0 },
      { type: 'wait', now: 180_100 },
      { type: 'tick', now: 180_200 },
    ]);
    expect(late.over).toBe(true);
  });
  it('gives every run an address that works on any device', () => {
    const run = { mode: 'rush5' as const, at: '2026-03-05T10:11:12.345Z' };
    expect(parseRunId(runPath(run).split('/').pop()!)).toEqual(run);
    for (const bad of ['', 'storm', 'storm-', 'nope-123', 'storm-99999999999999999'])
      expect(parseRunId(bad)).toBeUndefined();
  });
  it('streak: one skip, first mistake ends it', () => {
    let s = runReducer(newRun('streak'), { type: 'skip', now: 0, id: 'a', rating: 900 });
    expect(s.skipsLeft).toBe(0);
    expect(runReducer(s, { type: 'skip', now: 1, id: 'b', rating: 900 })).toBe(s);
    s = runReducer(s, { type: 'solved', now: 2, id: 'c', rating: 950 });
    s = runReducer(s, { type: 'wrong', now: 3, id: 'd', rating: 980 });
    expect(s.over).toBe(true);
    expect(s.score).toBe(1);
    expect(s.highest).toBe(950);
  });
  it('rush: three strikes', () => {
    const w = (n: number): RunEvent => ({ type: 'wrong', now: n, id: `${n}`, rating: 1000 });
    expect(play(newRun('survival'), [w(1), w(2)]).over).toBe(false);
    expect(play(newRun('survival'), [w(1), w(2), w(3)]).over).toBe(true);
  });
});

describe('saving runs', () => {
  const attempt = (id: string): PuzzleAttempt => ({
    puzzleId: id,
    at: `2026-01-01T10:00:0${id}Z`,
    mode: 'streak',
    solved: true,
    hinted: false,
    ms: 1,
    puzzleRating: 900,
    themes: [],
    fen: '',
    firstMove: '',
  });

  it('resumes an untimed run where it was left, skips included', () => {
    let s = runReducer(newRun('streak'), { type: 'move', now: 1000 });
    s = runReducer(s, { type: 'solved', now: 1000, id: 'a', rating: 950 });
    s = runReducer(s, { type: 'skip', now: 3000, id: 'b', rating: 980 });
    const next = puzzle({ id: 'c' });
    const row = toRun(s, 'then', 5000, next);
    expect(row).toMatchObject({ mode: 'streak', at: 'then', score: 1, ms: 4000, open: true, current: next });
    const back = resumeRun(row, 100_000);
    expect(back).toMatchObject({ score: 1, moves: 1, errors: 0, highest: 950, skipsLeft: 0, over: false });
    expect(back.puzzles).toEqual(s.puzzles);
    // the time away doesn't count
    expect(toRun(runReducer(back, { type: 'end', now: 101_000 }), 'then', 0).ms).toBe(5000);

    let v = runReducer(newRun('survival'), { type: 'wrong', now: 0, id: 'a', rating: 700 });
    v = resumeRun(toRun(v, 'then', 10), 0);
    expect(v.errors).toBe(1);
    expect(runReducer(newRun('streak'), { type: 'wrong', now: 0, id: 'a', rating: 900 }).over).toBe(true);
  });

  it('leaves only untimed runs open, and none that is over', () => {
    const one = (mode: 'storm' | 'rush3' | 'survival' | 'streak') =>
      runReducer(newRun(mode), { type: 'solved', now: 0, id: 'a', rating: 900 });
    expect(toRun(one('storm'), 't', 1, puzzle({}))).not.toHaveProperty('open');
    expect(toRun(one('rush3'), 't', 1)).not.toHaveProperty('open');
    expect(toRun(one('survival'), 't', 1).open).toBe(true);
    const over = toRun(runReducer(one('streak'), { type: 'end', now: 1 }), 't', 1, puzzle({}));
    expect(over).not.toHaveProperty('open');
    expect(over).not.toHaveProperty('current');
  });

  it('keeps one row per run however often it is saved, and links its attempts', async () => {
    const db = new ChessDB('runs-test');
    let s = runReducer(newRun('streak'), { type: 'solved', now: 0, id: '1', rating: 900 });
    const id = await saveRun(db, toRun(s, 't1', 1), attempt('1'));
    s = runReducer(s, { type: 'solved', now: 2, id: '2', rating: 930 });
    expect(await saveRun(db, toRun(s, 't1', 3), attempt('2'))).toBe(id);
    await saveRun(db, toRun(newRun('streak'), 't2', 0));
    expect(await db.puzzleRuns.count()).toBe(2);
    expect(await db.puzzleRuns.get(id)).toMatchObject({ score: 2, rev: 2, open: true });
    expect((await db.puzzleAttempts.toArray()).map((a) => a.runId)).toEqual([id, id]);

    await closeOpenRuns(db, 'survival');
    expect((await db.puzzleRuns.get(id))?.open).toBe(true);
    await closeOpenRuns(db, 'streak');
    expect((await db.puzzleRuns.toArray()).some((r) => r.open)).toBe(false);
    expect(await db.puzzleRuns.get(id)).toMatchObject({ score: 2, rev: 3 });
    db.close();
  });
});

describe('stats', () => {
  const at = (
    day: number,
    solved: boolean,
    themes: string[],
    r = 1500,
    before?: number,
    after?: number,
  ): PuzzleAttempt => ({
    puzzleId: `${day}${themes.join()}`,
    at: `2026-01-${String(day).padStart(2, '0')}T10:00:00Z`,
    mode: 'rated',
    solved,
    hinted: false,
    ms: 1,
    puzzleRating: r,
    themes,
    fen: '',
    firstMove: '',
    ratingBefore: before,
    ratingAfter: after,
  });
  it('performance shifts the average rating by the score', () => {
    expect(
      performance([
        { puzzleRating: 1500, solved: true },
        { puzzleRating: 1500, solved: false },
      ]),
    ).toBe(1500);
    expect(performance([{ puzzleRating: 1500, solved: true }])).toBe(1900);
  });
  const names = (as: PuzzleAttempt[]) => {
    const { weak, strong } = strengths(themeStats(as));
    return { weak: weak.map((s) => s.theme), strong: strong.map((s) => s.theme) };
  };
  const times = (n: number, a: (i: number) => PuzzleAttempt) => Array.from({ length: n }, (_, i) => a(i));

  it('names a theme only after enough puzzles and with a real gap', () => {
    const few = times(3, () => at(1, true, ['fork'], 1500, 1500)).concat(
      times(3, () => at(1, false, ['pin'], 1500, 1500)),
    );
    expect(names(few)).toEqual({ weak: [], strong: [] });
    const many = times(14, (i) => at(1, i < 13, ['fork'], 1500, 1500)).concat(
      times(14, (i) => at(1, i < 1, ['pin'], 1500, 1500)),
      times(14, (i) => at(1, i < 8, ['skewer'], 1500, 1500)),
    );
    expect(names(many)).toEqual({ weak: ['pin'], strong: ['fork'] });
  });
  it('judges by the rating of the puzzles, not by the share solved', () => {
    // half of the hard ones solved is good; the easy ones are solved as often as expected
    const as = times(40, (i) => at(1, i % 2 === 0, ['fork'], 1900, 1500)).concat(
      times(200, (i) => at(1, i % 11 !== 0, ['pin'], 1100, 1500)),
    );
    expect(expectedScore(1500, 1900)).toBeCloseTo(1 / 11);
    expect(names(as)).toEqual({ weak: [], strong: ['fork'] });
  });
  it('does not call everything weak while the rating settles', () => {
    const as = times(120, (i) =>
      at(1, i % 6 === 0, [['fork', 'pin', 'skewer'][i % 3 === 0 ? 0 : i % 5 ? 1 : 2]], 1500, 1500),
    );
    expect(themeStats(as).reduce((n, s) => n + s.z, 0)).toBeLessThan(6);
    const same = times(120, (i) => at(1, i % 12 < 3, [['fork', 'pin', 'skewer'][Math.floor(i / 12) % 3]], 1500, 1500));
    expect(names(same)).toEqual({ weak: [], strong: [] });
  });
  it('finds next to nothing in random results', () => {
    const rand = rng32(5);
    let named = 0;
    for (let run = 0; run < 50; run++) {
      const as = times(500, () => {
        const r = 1300 + rand() * 400;
        return at(1, rand() < expectedScore(1500, r), [`t${Math.floor(rand() * 25)}`], r, 1500);
      });
      const n = names(as);
      named += n.weak.length + n.strong.length;
    }
    expect(named / 50).toBeLessThan(2); // of 25 themes
  });
  it('counts rated training by default, and never rates puzzles from your games', () => {
    const rated = at(1, true, ['fork'], 1500, 1500, 1510);
    const storm: PuzzleAttempt = { ...at(1, true, ['fork'], 800), mode: 'storm' };
    const mine: PuzzleAttempt = { ...at(1, false, ['mine', 'opening'], 1200), mode: 'mine' };
    expect(inScope([rated, storm, mine], 'rated')).toEqual([rated]);
    expect(themeStats([rated, storm, mine], 1500).map((s) => [s.theme, s.played])).toEqual([['fork', 2]]);
    expect(summary([mine])).toMatchObject({ played: 1, perf: undefined });
    expect(summary([rated, mine]).perf).toBe(1900);
  });
  it('rating series keeps the last rating per day', () => {
    expect(
      ratingSeries([
        at(1, true, [], 1500, 1500, 1510),
        at(1, true, [], 1500, 1510, 1520),
        at(2, false, [], 1500, 1520, 1505),
      ]),
    ).toEqual([
      { date: '2026-01-01', rating: 1520 },
      { date: '2026-01-02', rating: 1505 },
    ]);
  });
});

describe('puzzles from my games', () => {
  const moves = ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'];
  it('turns my blunder into a puzzle set up by the previous move', async () => {
    const fens = gameFens(moves);
    const engine: Analyser = {
      analyse: async (fen) => {
        const first = new Chess(fen).moves({ verbose: true })[0];
        const e =
          fen === fens[6]
            ? { cp: 900, best: 'h5f7' }
            : fen === fens[5]
              ? { cp: 0, best: 'g7g6' }
              : { cp: 0, best: first.from + first.to };
        return { bestmove: e.best, lines: [{ multipv: 1, depth: 10, cp: e.cp, pv: [e.best] }] };
      },
      stop() {},
      terminate() {},
    };
    const plies = await analyzeGame({ moves }, engine, { depth: 8, multipv: 1 });
    const game = {
      id: 'g1',
      moves,
      opening: { eco: 'C20', name: "King's Pawn Game", family: "King's Pawn Game", plies: 2 },
      myColor: 'black' as const,
      myRating: 1200,
      playedAt: '',
    };
    const ps = puzzlesFromGame(game, { plies }, 'custom');
    const p = ps.find((x) => x.ply === 6)!;
    expect(p).toBeDefined();
    expect(p.fen).toBe(fens[4]);
    expect(p.moves).toEqual(['f1c4', 'g7g6']);
    expect(p.source).toBe('mine');
    expect(p.themes).toContain('mine');
    expect(puzzlesFromGame({ ...game, myColor: undefined }, { plies }, 'custom')).toEqual([]);
  });

  it('tags the phase as the review divides the game, and says where the puzzle comes from', () => {
    const rand = rng32(11);
    const seen = new Set<string>();
    for (let g = 0; g < 8; g++) {
      const { moves, plies } = randomReviewed(rand, 160);
      const opening = { eco: 'A00', name: '', family: '', plies: 0 };
      for (const method of ['lichess', 'custom'] as const) {
        const { phases } = buildReview({ moves, opening }, plies, method);
        const game = { id: 'g', moves, opening, myColor: 'white' as const, opponent: 'Bo', playedAt: '2026-01-01' };
        for (const p of puzzlesFromGame(game, { plies }, method)) {
          expect(p.themes[2]).toBe(phaseOf(p.ply!, phases));
          expect(p.from).toEqual({ opponent: 'Bo', playedAt: '2026-01-01', played: moves[p.ply! - 1] });
          seen.add(p.themes[2]);
        }
      }
    }
    expect(seen).toContain('endgame');
  }, 60000);

  // puzzlesFromGame rules most moves out without a full review, so it must still find exactly the review's mistakes
  it('finds the same mistakes as the full review', () => {
    const rand = rng32(7);
    let total = 0;
    for (let g = 0; g < 12; g++) {
      const { moves, plies } = randomReviewed(rand, 60);
      const opening = { eco: 'A00', name: '', family: '', plies: g };
      for (const method of REVIEW_METHODS) {
        const review = buildReview({ moves, opening }, plies, method);
        for (const myColor of ['white', 'black'] as const) {
          const mine = puzzlesFromGame({ id: 'g', moves, opening, myColor, playedAt: '' }, { plies }, method);
          const want = review.moves.filter(
            (m) => m.color === myColor[0] && m.ply >= 2 && m.bestUci && ['mistake', 'miss', 'blunder'].includes(m.cls),
          );
          expect(mine.map((p) => [p.ply, p.themes[1], p.moves[1]])).toEqual(want.map((m) => [m.ply, m.cls, m.bestUci]));
          total += mine.length;
        }
      }
    }
    expect(total).toBeGreaterThan(60);
  }, 60000); // CPU-heavy: CI runners are slower than the default 5 s allows

  it('rebuilds only re-reviewed games', async () => {
    const db = new ChessDB('mine-test');
    const { moves, plies } = randomReviewed(rng32(3), 40);
    const game = {
      id: 'g1',
      moves,
      opening: { eco: 'A00', name: '', family: '', plies: 0 },
      myColor: 'white',
      playedAt: '2026-01-01',
      white: { name: 'a' },
      black: { name: 'b' },
    } as unknown as Game;
    const review = { gameId: 'g1', engine: 'lite', depth: 8, multipv: 3, version: 2, createdAt: '1', plies };
    await putGames(db, [game]);
    await putReviews(db, [review]);
    const cache: MineCache = new Map();
    expect((await buildMyPuzzles(db, cache, 'custom')).length).toBeGreaterThan(0);
    const built = cache.get('g1')!;
    await buildMyPuzzles(db, cache, 'custom');
    expect(cache.get('g1')).toBe(built);
    await putReviews(db, [{ ...review, createdAt: '2' }]);
    await buildMyPuzzles(db, cache, 'custom');
    expect(cache.get('g1')).not.toBe(built);
    // another default method judges the game again
    const again = cache.get('g1');
    await buildMyPuzzles(db, cache, 'lichess');
    expect(cache.get('g1')).not.toBe(again);
    db.close();
  });
});

describe('schema v4', () => {
  it('upgrades a version 3 database and keeps its games', async () => {
    const name = 'upgrade-test';
    const old = new Dexie(name);
    old.version(3).stores({
      games: 'id, playedAt, platform, timeClass, myColor, importId',
      imports: '++id, at',
      settings: 'key',
      reviews: 'gameId',
      annotations: 'gameId',
    });
    await old.table('games').put({ id: 'g', playedAt: '2026-01-01' });
    old.close();
    const db = new ChessDB(name);
    expect(await db.games.count()).toBe(1);
    await db.puzzleAttempts.add({
      puzzleId: 'p',
      at: '2026',
      mode: 'rated',
      solved: true,
      hinted: false,
      ms: 1,
      puzzleRating: 1500,
      themes: ['fork', 'pin'],
      fen: '',
      firstMove: '',
    });
    expect(await db.puzzleAttempts.where('themes').equals('pin').count()).toBe(1);
    db.close();
  });
});
