import 'fake-indexeddb/auto';
import { Chess } from 'chess.js';
import Dexie from 'dexie';
import { describe, expect, it, vi } from 'vitest';
import { putGames, putReviews } from '../db/gameFacts';
import type { GameFact } from '../db/gameFacts';
import { ChessDB, type Game } from '../db/schema';
import type { Analyser } from '../engine/uci';
import { analyzeGame, gameFens } from '../review/analyzeGame';
import { phaseOf } from '../review/phases';
import type { PlyAnalysis } from '../review/types';
import { decodeRow, decodeShard, encodeRow, parseCsvLine, rng32, type PuzzleMeta, type ShardInfo } from './codec';
import { buildReview } from '../review/buildReview';
import { REVIEW_METHODS } from '../review/methods';
import { buildMyPuzzles, ownPuzzle, puzzlesFromGame, type MineCache } from './fromGames';
import { glickoUpdate, ratePuzzle, DEFAULT_GLICKO } from './glicko';
import { APART, fitsMine, pickMine } from './mine';
import { chooseFrom, missingFor, pickPuzzle, preferOnDevice, shardOrder, solverColor } from './picker';
import {
  comboBonus,
  missedIn,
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
import { readDays, saveDays } from './days';
import { afterBreak, canPickStart, mergedRating, startAt, suggestedStart } from './rating';
import { loadOpenPuzzle, saveOpenPuzzle } from './openPuzzle';
import { askEngine, needsEngine } from './judge';
import { fmtTime, Stopwatch } from './stopwatch';
import { finishedState, giveUp, playMove, playReply, retry, solutionFens, startSolve } from './solve';
import {
  expectedScore,
  performance,
  ratingChange,
  ratingSeries,
  ratingSteps,
  strengths,
  sumTotals,
  themeStats,
  totalsOf,
} from './stats';
import { addSolve, closeOpenRuns, dailyAttempt, gameRating, history, saveRun, setSaved, settleRating } from './store';
import { lineThemes, solveLine } from './ownLine';
import { angleWeight, puzzleOpening, yourOpenings } from './themes';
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

describe('one result on an unsettled rating', () => {
  it('moves it 200 points at most, and still finds the level', () => {
    const miss = ratePuzzle(DEFAULT_GLICKO, { rating: 900, rd: 80 }, false);
    expect(miss.rating).toBeCloseTo(1300);
    expect(miss.rd).toBeGreaterThan(110); // the next results go on moving it
    expect(ratePuzzle(DEFAULT_GLICKO, { rating: 2100, rd: 80 }, true).rating).toBeCloseTo(1700);
    // a settled rating moves by less anyway
    const settled = { rating: 1500, rd: 60, vol: 0.09, games: 100 };
    expect(ratePuzzle(settled, { rating: 1500, rd: 80 }, true).rating).toBeCloseTo(
      glickoUpdate(settled, [{ rating: 1500, rd: 80, score: 1 }]).rating,
    );
    for (const level of [700, 2300]) {
      const rand = rng32(7);
      let p = DEFAULT_GLICKO;
      let sum = 0;
      for (let i = 0; i < 60; i++) {
        p = ratePuzzle(p, { rating: p.rating, rd: 80 }, rand() < expectedScore(level, p.rating));
        if (i >= 40) sum += p.rating / 20;
      }
      expect(Math.abs(sum - level)).toBeLessThan(100);
    }
  });
});

describe('own-game puzzles and good moves', () => {
  // Black to move first; White then has the best move Qd1-d8 against other moves of the stored lines
  const own = puzzle({
    source: 'mine',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 b - - 0 1',
    moves: ['h7h6', 'd1d8', 'g8h7', 'd8d5'],
    judged: { win: 90, good: ['d1d7'], bad: ['d1d2'] },
  });
  const start = startSolve(own);

  it('accepts a good move and says what was stronger', () => {
    const { state, result } = playMove(start, 'd1d7');
    expect(result).toBe('solved');
    expect(state).toMatchObject({ failed: false, other: { ply: 1, uci: 'd1d7', good: true } });
    expect(playMove(start, 'd1d8').result).toBe('correct');
    expect(playMove(start, 'd1d2').result).toBe('wrong');
  });

  it('asks the engine only about moves the review has no line for', async () => {
    expect(['d1d8', 'd1d7', 'd1d2', 'd1a8'].map((u) => needsEngine(start, u))).toEqual([false, false, false, false]);
    expect(needsEngine(start, 'd1d3')).toBe(true);
    // a puzzle from the database has one answer
    expect(needsEngine(startSolve({ ...own, judged: undefined }), 'd1d3')).toBe(false);
    const says = (cp: number) => askEngine(start, 'd1d3', () => Promise.resolve({ cp }));
    const cpOf = (win: number) => Math.round(Math.log(win / (100 - win)) / 0.00368208);
    expect(await says(cpOf(90))).toBe('best');
    expect(await says(cpOf(86))).toBe('good');
    expect(await says(cpOf(80))).toBe('bad');
    expect(playMove(start, 'd1d3', 'good')).toMatchObject({ result: 'solved', state: { other: { good: true } } });
    expect(playMove(start, 'd1d3', 'bad').result).toBe('wrong');
  });

  it('counts nothing when the engine gives no answer', async () => {
    expect(await askEngine(start, 'd1d3', () => Promise.reject(new Error('stopped')))).toBe('unknown');
    expect(await askEngine(start, 'd1d3', () => Promise.resolve(undefined))).toBe('unknown');
    expect(playMove(start, 'd1d3', 'unknown')).toEqual({ state: start, result: 'unknown' });
  });

  it('remembers the first wrong move, also when the solution is shown', () => {
    let s = retry(playMove(start, 'd1d2').state);
    s = retry(playMove(s, 'd1d3', 'bad').state);
    expect(s.wrong).toEqual({ ply: 1, uci: 'd1d2' });
    expect(giveUp(s).wrong).toEqual({ ply: 1, uci: 'd1d2' });
  });
});

describe('puzzle rating', () => {
  const solve = (id: string, at: string, solved = true, over: Partial<PuzzleAttempt> = {}): PuzzleAttempt => ({
    puzzleId: id,
    at,
    mode: 'rated',
    solved,
    hinted: false,
    ms: 1,
    puzzleRating: 1500,
    puzzleRd: 80,
    themes: [],
    fen: '',
    firstMove: '',
    ...over,
  });
  const rating = async (db: ChessDB) => {
    const row = await db.settings.get('puzzleRating');
    return row?.key === 'puzzleRating' ? row.value : undefined;
  };

  it('moves less when the theme hints at the answer', () => {
    const full = ratePuzzle(DEFAULT_GLICKO, { rating: 1500, rd: 80 }, true);
    const half = ratePuzzle(DEFAULT_GLICKO, { rating: 1500, rd: 80 }, true, 0.5);
    expect(half.rating - 1500).toBeCloseTo((full.rating - 1500) / 2);
    expect(half.games).toBe(1);
  });

  it('is less certain after a long break only', () => {
    const p = { rating: 1700, rd: 60, vol: 0.09, games: 200 };
    expect(afterBreak(p, '2026-01-01T00:00:00Z', '2026-01-10T00:00:00Z')).toBe(p);
    expect(afterBreak(p, undefined, '2026-01-10T00:00:00Z')).toBe(p);
    expect(afterBreak(p, '2025-01-01T00:00:00Z', '2026-01-01T00:00:00Z').rd).toBeCloseTo(110);
    expect(afterBreak(p, '2000-01-01T00:00:00Z', '2026-01-01T00:00:00Z').rd).toBe(200);
    expect(afterBreak(DEFAULT_GLICKO, '2025-01-01T00:00:00Z', '2026-01-01T00:00:00Z').rd).toBe(500);
  });

  it('suggests a start from the newest rated games, before the first puzzle only', async () => {
    expect(suggestedStart({ platform: 'lichess', timeClass: 'blitz', rating: 1812 })).toBe(1800);
    expect(suggestedStart({ platform: 'chesscom', timeClass: 'rapid', rating: 900 })).toBe(1250);
    expect(suggestedStart({ platform: 'chesscom', timeClass: 'rapid', rating: 2300 })).toBe(2300);
    expect(canPickStart(DEFAULT_GLICKO)).toBe(true);
    expect(canPickStart(startAt(1500))).toBe(false);
    const db = new ChessDB('start-test');
    const game = (id: string, timeClass: string, myRating: number, day: number, rated = true) =>
      ({
        id,
        timeClass,
        myRating,
        rated,
        platform: 'lichess',
        myResult: 'win',
        playedAt: `2026-01-0${day}T00:00:00Z`,
      }) as GameFact;
    await db.gameFacts.bulkAdd([
      game('a', 'blitz', 1700, 1),
      game('b', 'blitz', 1750, 2),
      game('c', 'blitz', 1300, 3, false),
    ]);
    expect(await gameRating(db)).toEqual({ platform: 'lichess', timeClass: 'blitz', rating: 1750 });
    db.close();
  });

  it('counts the puzzles of two devices that were offline, in the order they were solved', async () => {
    const [a, b, one] = ['rate-a', 'rate-b', 'rate-one'].map((n) => new ChessDB(n));
    const day = (h: number) => `2026-02-01T${String(h).padStart(2, '0')}:00:00.000Z`;
    for (const db of [a, b, one]) for (let i = 0; i < 5; i++) await addSolve(db, solve(`s${i}`, day(i), i % 2 === 0));
    expect(mergedRating(await a.puzzleAttempts.toArray())).toEqual(await rating(a)); // nothing to rebuild
    // each goes on alone, then gets the other's attempts and the rating of the one with more games
    const mine = [solve('a1', day(6)), solve('a2', day(9))];
    const theirs = [solve('b1', day(7), false), solve('b2', day(8)), solve('b3', day(10))];
    for (const x of mine) await addSolve(a, x);
    for (const x of theirs) await addSolve(b, x);
    for (const x of [...mine, ...theirs].sort((p, q) => p.at.localeCompare(q.at))) await addSolve(one, x);
    const from = (db: ChessDB) => db.puzzleAttempts.toArray();
    const [ofA, ofB] = [await from(a), await from(b)];
    const send = (rows: PuzzleAttempt[]) => rows.map(({ id: _id, ...r }) => r);
    await a.puzzleAttempts.bulkAdd(send(ofB.filter((x) => x.puzzleId.startsWith('b'))));
    await b.puzzleAttempts.bulkAdd(send(ofA.filter((x) => x.puzzleId.startsWith('a'))));
    expect([await settleRating(a), await settleRating(b)]).toEqual([true, true]);
    const want = await rating(one);
    expect(want!.games).toBe(10);
    for (const db of [a, b]) {
      expect((await rating(db))!.games).toBe(10);
      expect((await rating(db))!.rating).toBeCloseTo(want!.rating, 6);
      expect(await settleRating(db)).toBe(false); // settled
    }
    // the next puzzle builds on it
    await addSolve(a, solve('a3', day(12)));
    expect(await settleRating(a)).toBe(false);
    for (const db of [a, b, one]) db.close();
  });

  it('keeps the rating while some of the attempts behind it are missing', async () => {
    const db = new ChessDB('rate-part');
    const day = (h: number) => `2026-02-01T0${h}:00:00.000Z`;
    for (let i = 0; i < 6; i++) await addSolve(db, solve(`s${i}`, day(i), i % 3 !== 0));
    const full = await rating(db);
    // a backup file that was cut short, or an upload that stopped half-way
    const [, , third, , , last] = await db.puzzleAttempts.toArray();
    await db.puzzleAttempts.delete(last.id!);
    expect(await settleRating(db)).toBe(false);
    await db.puzzleAttempts.delete(third.id!);
    expect(await settleRating(db)).toBe(false);
    expect(await rating(db)).toEqual(full);
    db.close();
  });

  it('leaves ratings from before 3.0 alone unless their attempts disagree', () => {
    const old = (at: string, before: number, after: number) =>
      solve(at, `2026-01-0${at}T00:00:00Z`, after > before, { ratingBefore: before, ratingAfter: after });
    expect(mergedRating([old('1', 1500, 1600), old('2', 1600, 1580)])).toBeUndefined();
    const merged = mergedRating([old('1', 1500, 1600), old('2', 1500, 1400), old('3', 1600, 1650)])!;
    expect(merged.games).toBe(3);
  });
});

describe('themes and openings', () => {
  it('gives fewer points where the theme is a hint', () => {
    expect(['fork', 'mateIn2', 'enPassant', 'quietMove'].map(angleWeight)).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(['mix', 'endgame', 'short', 'crushing', 'opening:Italian_Game'].map(angleWeight).some(Boolean)).toBe(false);
  });
  it('splits the opening of a puzzle in the family that can be trained and the variation', () => {
    expect(puzzleOpening(['Italian_Game', 'Italian_Game_Anti-Fried_Liver_Defense'])).toEqual({
      tag: 'Italian_Game',
      family: 'Italian Game',
      variation: 'Anti-Fried Liver Defense',
    });
    expect(puzzleOpening(['Italian_Game'])?.variation).toBe('');
    expect(puzzleOpening([])).toBeUndefined();
  });
});

describe('the open puzzle', () => {
  it('is kept per angle until it is over, without storing the puzzle twice', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
    const p = puzzle({
      id: 'open',
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      moves: ['e2e4', 'e7e5'],
    });
    const open = { puzzle: p, rated: true, picked: 'normal|any', hinted: true, ms: 1200 };
    saveOpenPuzzle('mix', { ...open, state: startSolve(p) });
    saveOpenPuzzle('fork', { ...open, puzzle: puzzle({ id: 'other' }) });
    const back = loadOpenPuzzle('mix')!;
    expect(back).toMatchObject(open);
    expect(back.state).toBeDefined();
    expect(back.state).not.toHaveProperty('puzzle');
    saveOpenPuzzle('mix', undefined);
    expect(loadOpenPuzzle('mix')).toBeUndefined();
    expect(loadOpenPuzzle('fork')?.puzzle.id).toBe('other');
    for (const bad of ['{', '{}', '[["mix",null]]', '[["mix",{"puzzle":{}}]]']) {
      store.set('chess-stats:puzzle-open', bad);
      expect(loadOpenPuzzle('mix')).toBeUndefined();
    }
    vi.unstubAllGlobals();
  });
});

describe('time spent', () => {
  it('stands still while the tab is hidden', () => {
    let now = 0;
    const w = new Stopwatch(() => now);
    now = 5;
    expect(w.ms).toBe(0);
    w.start();
    now = 105;
    w.start();
    w.pause();
    now = 9000;
    expect(w.ms).toBe(100);
    w.start();
    now = 9050;
    expect(w.ms).toBe(150);
    w.reset(70);
    expect(w.ms).toBe(70);
    expect([fmtTime(300), fmtTime(8400), fmtTime(84_000), fmtTime(3_725_000)]).toEqual([
      '1 s',
      '8 s',
      '1:24',
      '1:02:05',
    ]);
  });
});

describe('puzzle history', () => {
  it('pages newest first, filtered by result, mode, theme or saved', async () => {
    const db = new ChessDB('history-test');
    const add = (n: number, over: Partial<PuzzleAttempt>) =>
      addSolve(db, {
        puzzleId: `p${n}`,
        at: `2026-01-01T00:0${n}:00.000Z`,
        mode: 'casual',
        solved: true,
        hinted: false,
        ms: 1,
        puzzleRating: 1500,
        themes: ['fork'],
        fen: '',
        firstMove: '',
        ...over,
      });
    await add(1, {});
    await add(3, { solved: false });
    await add(2, { mode: 'storm', themes: ['pin'] });
    await add(4, { hinted: true });
    const ids = async (...a: [Parameters<typeof history>[1], number?]) =>
      (await history(db, a[0], a[1] ?? 10)).map((x) => x.puzzleId);
    expect(await ids({})).toEqual(['p4', 'p3', 'p2', 'p1']);
    expect(await ids({}, 2)).toEqual(['p4', 'p3']);
    expect(await ids({ mode: 'casual', result: 'solved' })).toEqual(['p1']);
    expect(await ids({ result: 'hint' })).toEqual(['p4']);
    expect(await ids({ theme: 'pin' })).toEqual(['p2']);
    await setSaved(db, 'p2', true);
    await setSaved(db, 'p3', true);
    expect(await ids({ saved: true })).toEqual(['p3', 'p2']);
    expect(await ids({ saved: true, mode: 'storm' })).toEqual(['p2']);
    await setSaved(db, 'p3', false);
    expect(await ids({ saved: true })).toEqual(['p2']);
    db.close();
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
    // an opening with several tags
    const both = { angle: 'opening:Other,Italian_Game', target: 1500, exclude: new Set<string>(), rand };
    expect((await pickPuzzle(meta, load, both))?.id).toBe('b0');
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

describe('picker: what is left out', () => {
  const shard = (band: number, count: number): ShardInfo => ({
    file: `${band}-0`,
    band,
    count,
    themes: { 0: count },
    openings: {},
  });
  const meta = (...shards: ShardInfo[]) => ({ themes: ['fork'], openings: [], shards }) as unknown as PuzzleMeta;
  const rand = () => 0.5;

  it('trains on puzzles with a reliable rating while there are any', async () => {
    const themes = ['fork'];
    const rough = [puzzle({ id: 'rd', rd: 140, themes }), puzzle({ id: 'disliked', popularity: 10, themes })];
    const good = puzzle({ id: 'good', rating: 1560, themes });
    const o = { angle: 'fork', target: 1500, exclude: new Set<string>(), rand, settled: true };
    expect(chooseFrom([...rough, good], o)?.id).toBe('good');
    const load = () => Promise.resolve([...rough, good]);
    for (const count of [3, 900]) {
      expect((await pickPuzzle(meta(shard(1500, count)), load, o))?.id).toBe('good');
      const seen = { ...o, exclude: new Set(['good']) };
      expect(['rd', 'disliked']).toContain((await pickPuzzle(meta(shard(1500, count)), load, seen))?.id);
    }
  });

  it('goes through every file of a small selection, nearest first', async () => {
    const files = Array.from({ length: 12 }, (_, i) => shard(1000 + i * 100, 2));
    const loaded: string[] = [];
    const load = (file: string) => {
      loaded.push(file);
      const rating = Number(file.split('-')[0]) + 10;
      return Promise.resolve([0, 1].map((n) => puzzle({ id: `${file}/${n}`, rating, themes: ['fork'] })));
    };
    const exclude = new Set<string>();
    const pick = () => pickPuzzle(meta(...files), load, { angle: 'fork', target: 1500, exclude, rand });
    const first = await pick();
    expect(loaded).toEqual(['1500-0']);
    exclude.add(first!.id);
    for (let p = await pick(); p; p = await pick()) exclude.add(p.id);
    expect(exclude.size).toBe(24);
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
  it("doesn't count yesterday's puzzle, finished after midnight, as today's", async () => {
    const db = new ChessDB('daily-midnight');
    const now = new Date(2026, 2, 5, 0, 20);
    const solved = {
      puzzleId: 'late',
      at: new Date(2026, 2, 5, 0, 10).toISOString(),
      mode: 'daily' as const,
      solved: true,
      hinted: false,
      ms: 1,
      puzzleRating: 1,
      themes: [],
      fen: '',
      firstMove: '',
    };
    await addSolve(db, { ...solved, day: '2026-03-04' });
    expect(await dailyAttempt(db, now)).toBeUndefined();
    await addSolve(db, { ...solved, puzzleId: 'today', day: '2026-03-05' });
    expect(await dailyAttempt(db, now)).toMatchObject({ puzzleId: 'today' });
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
  it('tells a skipped puzzle from a missed one, and keeps the move that was wrong', () => {
    const miss = { fen: 'f', best: 'e2e4', played: 'd2d4' };
    const s = play(newRun('streak'), [
      { type: 'skip', now: 0, id: 'a', rating: 900 },
      { type: 'solved', now: 1, id: 'b', rating: 930 },
      { type: 'wrong', now: 2, id: 'c', rating: 960, miss },
    ]);
    const run = toRun(s, 't', 3);
    expect(missedIn(run)).toEqual([{ id: 'c', rating: 960, solved: false, miss }]);
    expect(run.puzzles[0]).toMatchObject({ solved: false, skipped: true });
    expect(run.errors).toBe(1);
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
    const perf = (as: PuzzleAttempt[]) => performance(totalsOf(as));
    expect(perf([at(1, true, []), at(1, false, [])])).toBe(1500);
    expect(perf([at(1, true, [])])).toBe(1900);
  });
  const names = (as: PuzzleAttempt[]) => {
    const { weak, strong } = strengths(themeStats(totalsOf(as)));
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
    expect(themeStats(totalsOf(as)).reduce((n, s) => n + s.z, 0)).toBeLessThan(6);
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
    const all = totalsOf([rated, storm, mine], 1500);
    expect(themeStats(all).map((s) => [s.theme, s.played])).toEqual([['fork', 2]]);
    expect(all.played).toBe(3);
    expect(performance(totalsOf([mine]))).toBeUndefined();
    expect(performance(totalsOf([rated, mine]))).toBe(1900);
  });
  it('totals of several days add up to the totals of all their attempts', () => {
    const a = [at(1, true, ['fork'], 1400, 1500), at(1, false, ['fork', 'pin'], 1600, 1510)];
    const b = [at(2, true, ['pin'], 1450, 1490)];
    expect(themeStats(sumTotals([totalsOf(a), totalsOf(b)]))).toEqual(themeStats(totalsOf([...a, ...b])));
  });

  it('adds up one row per local day, again only for days whose attempts changed', async () => {
    const db = new ChessDB('days-test');
    const local = (d: number, h: number) => new Date(2026, 0, d, h).toISOString();
    await db.puzzleAttempts.bulkAdd([
      { ...at(1, true, ['fork'], 1500, 1500, 1510), at: local(1, 0) }, // still 31 December in UTC east of Greenwich
      { ...at(1, true, ['fork'], 1500, 1510, 1520), at: local(1, 23) },
      { ...at(2, false, ['pin'], 1500, 1520, 1505), at: local(2, 12) },
      { ...at(2, true, ['pin'], 900), mode: 'storm', at: local(2, 13) },
    ]);
    const first = await readDays(db);
    expect(first.fresh.map((d) => d.day)).toEqual(['2026-01-01', '2026-01-02']);
    expect(ratingSeries(first.days)).toEqual([
      { date: '2026-01-01', rating: 1520 },
      { date: '2026-01-02', rating: 1505 },
    ]);
    expect(ratingChange(first.days)).toBe(5);
    expect(first.days.map((d) => [d.all.played, d.rated.played])).toEqual([
      [2, 2],
      [2, 1],
    ]);
    await saveDays(db, first);
    expect(await readDays(db)).toMatchObject({ fresh: [], gone: [], days: first.days });
    // solved on another device, or restored
    const id = await db.puzzleAttempts.add({ ...at(1, true, ['fork'], 1500), mode: 'casual', at: local(1, 5) });
    const second = await readDays(db);
    expect(second.fresh.map((d) => [d.day, d.all.played])).toEqual([['2026-01-01', 3]]);
    await db.puzzleAttempts.where('at').above(local(2, 0)).delete();
    await db.puzzleAttempts.delete(id);
    expect((await readDays(db)).gone).toEqual(['2026-01-02']);
    db.close();
  });
  it('shows every result while there is only one day', () => {
    expect(
      ratingSteps([at(1, true, [], 1500, 1510, 1520), at(1, true, [], 900), at(1, true, [], 1500, 1520, 1504)]),
    ).toEqual([1510, 1520, 1504]);
    expect(ratingSteps([])).toEqual([]);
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

  it('opens one puzzle by its id, also when the method no longer calls the move a mistake', async () => {
    const db = new ChessDB('own-test');
    const { moves, plies } = randomReviewed(rng32(3), 40);
    const game = {
      id: 'g-1',
      moves,
      opening: { eco: 'A00', name: '', family: '', plies: 0 },
      myColor: 'white',
      playedAt: '2026-01-01',
      white: 'a',
      black: 'b',
    } as unknown as Game;
    await putGames(db, [game]);
    await putReviews(db, [{ gameId: 'g-1', engine: 'lite', depth: 8, multipv: 3, version: 2, createdAt: '1', plies }]);
    const listed = await buildMyPuzzles(db, new Map(), 'custom');
    expect(await ownPuzzle(db, listed[0].id, 'custom')).toEqual(listed[0]);
    const other = Array.from({ length: 19 }, (_, i) => `g-g-1-${3 + i * 2}`).filter(
      (id) => !listed.some((p) => p.id === id),
    );
    const built = await Promise.all(other.map((id) => ownPuzzle(db, id, 'custom')));
    expect(built.filter(Boolean).length).toBeGreaterThan(0);
    expect(await ownPuzzle(db, 'g-gone-3', 'custom')).toBeUndefined();
    db.close();
  });

  const line = (fen: string, moves: string): PlyAnalysis =>
    ({ fen, lines: [{ cp: 900, pv: moves.split(' ') }] }) as PlyAnalysis;
  it('goes on while the next move is clearly best, and stops where it is not', () => {
    // mate in 2: 1.Ra8+ Rd8 2.Rxd8#
    const mate = '3r2k1/5ppp/8/8/8/8/R4PPP/R5K1 w - - 0 1';
    expect(solveLine(line(mate, 'a2a8 d8a8 a1a8'), false)).toEqual(['a2a8', 'd8a8', 'a1a8']);
    expect(lineThemes(mate, ['a2a8', 'd8a8', 'a1a8'])).toEqual(['short', 'mate', 'mateIn2', 'backRankMate']);
    // other first moves are just as good: only the first is asked for
    expect(solveLine(line(mate, 'a2a8 d8a8 a1a8'), true)).toEqual(['a2a8']);
    // a quiet move after it: nothing says it is the only one
    expect(solveLine(line(mate, 'g2g3 h7h6 h2h4'), false)).toEqual(['g2g3']);
    // the knight forks king and queen, then takes the queen
    const fork = '3qk3/8/8/3N4/8/8/8/4K3 w - - 0 1';
    expect(solveLine(line(fork, 'd5c7'), false)).toEqual(['d5c7']);
    const royal = 'q3k3/8/8/3N4/8/8/8/4K3 w - - 0 1';
    expect(solveLine(line(royal, 'd5c7 e8d7 c7a8 d7c8'), false)).toEqual(['d5c7', 'e8d7', 'c7a8']);
    expect(lineThemes(royal, ['d5c7', 'e8d7', 'c7a8'])).toEqual(['short', 'fork']);
    // two rooks to take, both free: neither is the one answer
    const two = 'r6k/8/8/8/8/8/1P6/QK5r w - - 0 1';
    expect(solveLine(line(two, 'b1c2 h8g7 a1h1'), false)).toEqual(['b1c2']);
  });
  it('names simple motifs', () => {
    expect(lineThemes('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', ['d1d5'])).toEqual(['oneMove', 'hangingPiece']);
    expect(lineThemes('4k3/8/2p5/3n4/8/8/8/3RK3 w - - 0 1', ['d1d5'])).toEqual(['oneMove']);
    expect(lineThemes('7k/P7/8/8/8/8/8/4K3 w - - 0 1', ['a7a8q'])).toEqual(['oneMove', 'promotion']);
    // the bishop steps off the file and the rook checks; it checks as well from b5
    expect(lineThemes('4k3/8/8/8/8/8/4B3/4RK2 w - - 0 1', ['e2h5'])).toEqual([
      'oneMove',
      'doubleCheck',
      'discoveredCheck',
    ]);
    expect(lineThemes('4k3/8/8/8/8/8/4B3/4RK2 w - - 0 1', ['e2d3'])).toEqual(['oneMove', 'discoveredCheck']);
  });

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
