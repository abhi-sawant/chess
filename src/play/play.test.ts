import { Chess, DEFAULT_POSITION } from 'chess.js';
import { describe, expect, it } from 'vitest';
import type { MyReview } from '../stats/reviewInsights';
import { ENDGAME_GROUPS, ENDGAMES, nextEndgame } from './endgames';
import {
  canTakeBack,
  endOf,
  fenAfter,
  fenNow,
  goalMet,
  HOLD_MOVES,
  numbered,
  playableFen,
  playHref,
  playMove,
  startPlay,
  takeBack,
  turnOf,
  type Goal,
  type PlayState,
  type Side,
} from './play';
import solutions from './solutions.json';
import { spoiledEndgames } from './spoiled';
import { addResult } from './store';

function run(fen: string, side: Side, ucis: string[], goal?: Goal): PlayState {
  let s = startPlay(fen, side, goal);
  for (const u of ucis) {
    const next = playMove(s, u);
    if (!next) throw new Error(`illegal ${u}`);
    s = next;
  }
  return s;
}
const QUIET = '8/8/3k4/3p4/3P4/3K4/8/8 w - - 0 1';

describe('how a game ends', () => {
  it('by checkmate, for either side', () => {
    const s = run(DEFAULT_POSITION, 'black', ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(endOf(s)).toEqual({ kind: 'checkmate', winner: 'black' });
    expect(endOf(run(DEFAULT_POSITION, 'black', ['f2f3', 'e7e5', 'g2g4']))).toBeUndefined();
  });
  it('by stalemate and by too little material', () => {
    expect(endOf(run('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'white', ['f1f7']))).toEqual({
      kind: 'stalemate',
      winner: null,
    });
    expect(endOf(run('8/8/8/8/8/2k5/3p4/3K4 b - - 0 1', 'black', ['c3d3']))?.kind).toBe('stalemate');
    expect(endOf(run('8/8/8/8/8/4k3/3p4/3K4 w - - 0 1', 'white', []))).toBeUndefined();
    expect(endOf(run('8/8/8/8/8/8/2kp4/4K3 w - - 0 1', 'white', ['e1e2']))).toBeUndefined();
    expect(endOf(run('8/8/8/8/8/2k5/3p4/4K3 w - - 0 1', 'white', ['e1d1', 'c3b2', 'd1d2']))?.kind).toBe('material');
  });
  it('by the third repetition, counting the position it started from', () => {
    const round = ['d3e3', 'd6e6', 'e3d3', 'e6d6'];
    expect(endOf(run(QUIET, 'white', round))).toBeUndefined();
    expect(endOf(run(QUIET, 'white', [...round, ...round]))).toEqual({ kind: 'repetition', winner: null });
  });
  it('by the fifty-move rule, with the moves the position already counts', () => {
    const fen = QUIET.replace('0 1', '99 80');
    expect(endOf(run(fen, 'white', ['d3e3']))).toEqual({ kind: 'fifty', winner: null });
    // mate on the hundredth move still wins
    const mate = endOf(run('7k/8/6K1/8/8/8/8/R7 w - - 99 80', 'white', ['a1a8']));
    expect(mate).toEqual({ kind: 'checkmate', winner: 'white' });
  });
  it('by resigning', () => {
    const s = { ...run(QUIET, 'white', ['d3e3']), resigned: true };
    expect(endOf(s)).toEqual({ kind: 'resigned', winner: 'black' });
    expect(canTakeBack(s)).toBe(false);
  });
  it('when a draw was held long enough, unless the engine is winning', () => {
    // a walk without a third repetition, over the squares of an empty side of the board
    const long = (cp?: number): PlayState => ({
      ...startPlay(QUIET, 'white', 'draw'),
      moves: walk(HOLD_MOVES * 2),
      engineCp: cp,
    });
    expect(endOf(long(20))).toEqual({ kind: 'held', winner: null });
    expect(endOf(long(600))).toBeUndefined();
    expect(endOf(long())).toBeUndefined();
    expect(endOf({ ...long(20), goal: undefined })).toBeUndefined();
    expect(endOf({ ...long(20), moves: long().moves.slice(0, -2) })).toBeUndefined();
  });
});

/** Legal moves from QUIET that never repeat a position three times nor win a pawn. */
function walk(n: number) {
  const out: { uci: string; san: string; fen: string }[] = [];
  const c = new Chess(QUIET);
  const seen = new Map<string, number>();
  const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
  while (out.length < n) {
    const options = c.moves({ verbose: true }).filter((m) => !m.captured && m.piece === 'k');
    const best = options.reduce((a, b) => ((seen.get(key(b.after)) ?? 0) < (seen.get(key(a.after)) ?? 0) ? b : a));
    c.move(best);
    seen.set(key(best.after), (seen.get(key(best.after)) ?? 0) + 1);
    out.push({ uci: best.from + best.to, san: best.san, fen: c.fen() });
  }
  return out;
}

describe('playing', () => {
  it('refuses an illegal move and spells a promotion out', () => {
    const s = startPlay('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'white');
    expect(playMove(s, 'a7b8q')).toBeUndefined();
    expect(playMove(s, 'a7a8q')?.moves[0]).toMatchObject({ uci: 'a7a8q', san: 'a8=Q' });
  });
  it("takes back to the player's own last move", () => {
    const s = run(DEFAULT_POSITION, 'white', ['e2e4', 'e7e5', 'g1f3', 'b8c6']);
    expect(takeBack(s).moves.map((m) => m.uci)).toEqual(['e2e4', 'e7e5']);
    // the engine has not answered yet
    const early = run(DEFAULT_POSITION, 'white', ['e2e4', 'e7e5', 'g1f3']);
    expect(takeBack(early)).toMatchObject({ takenBack: 1, moves: [{ uci: 'e2e4' }, { uci: 'e7e5' }] });
    // the engine's first move stays: there is nothing of the player's before it
    expect(canTakeBack(run(DEFAULT_POSITION, 'black', ['e2e4']))).toBe(false);
    expect(fenNow(takeBack(takeBack(s)))).toBe(DEFAULT_POSITION);
  });
  it('numbers the moves from the position on', () => {
    const s = run('8/8/3k4/3p4/3P4/3K4/8/8 b - - 0 41', 'black', ['d6e6', 'd3e3', 'e6d6']);
    expect(numbered(s)).toEqual([
      { no: 41, black: 'Ke6' },
      { no: 42, white: 'Ke3', black: 'Kd6' },
    ]);
  });
  it('judges the goal', () => {
    const draw = { kind: 'fifty', winner: null } as const;
    expect(goalMet('win', draw, 'white')).toBe(false);
    expect(goalMet('draw', draw, 'white')).toBe(true);
    expect(goalMet('draw', { kind: 'checkmate', winner: 'white' }, 'white')).toBe(true);
    expect(goalMet('win', { kind: 'checkmate', winner: 'black' }, 'white')).toBe(false);
  });
  it('counts an endgame as done once it was reached without taking back', () => {
    const a = addResult(undefined, true, false, '1');
    expect(a).toEqual({ tries: 1, done: false, at: '1' });
    const b = addResult(a, true, true, '2');
    expect(addResult(b, false, true, '3')).toEqual({ tries: 3, done: true, at: '3' });
  });
});

describe('a position from an address', () => {
  it('comes back from its link', () => {
    const fen = new URL(playHref(QUIET, 'white'), 'http://x').searchParams.get('fen')!;
    expect(playableFen(fen)).toBe(QUIET);
  });
  it('is refused when it is impossible or over', () => {
    expect(playableFen('nonsense')).toBeUndefined();
    // black is in check and White is to move: Stockfish crashes on it
    expect(playableFen('8/8/8/8/1p6/1K6/8/k6R w - - 0 1')).toBeUndefined();
    expect(playableFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBeUndefined();
  });
  it('is found in a game', () => {
    expect(fenAfter(['e4', 'e5'], 1)).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
    expect(fenAfter(['e4', 'e4'], 2)).toBeUndefined();
  });
});

describe('the basic endgames', () => {
  it.each(ENDGAMES.map((e) => [e.id, e] as const))('%s is a legal position for the side that plays it', (_, e) => {
    expect(playableFen(e.fen)).toBe(e.fen);
    expect(turnOf(e.fen)).toBe(e.side);
  });
  it.each(ENDGAMES.map((e) => [e.id, e] as const))('%s has a solution that reaches its goal', (_, e) => {
    const ucis = (solutions as Record<string, string>)[e.id].split(' ');
    const s = run(e.fen, e.side, ucis, e.goal);
    // a held draw also needs what the engine thought of it, which the line doesn't keep
    const end = endOf({ ...s, engineCp: 0 });
    expect(end && goalMet(e.goal, end, e.side)).toBe(true);
  });
  it('have ids of their own and stay together in their groups', () => {
    expect(new Set(ENDGAMES.map((e) => e.id)).size).toBe(ENDGAMES.length);
    const inOrder = ENDGAME_GROUPS.flatMap((g) => ENDGAMES.filter((e) => e.group === g));
    expect(inOrder).toEqual(ENDGAMES);
  });
  it('lead on to the next one that is open, and round to the first', () => {
    expect(nextEndgame(ENDGAMES[0].id, (id) => id === ENDGAMES[1].id)).toBe(ENDGAMES[2]);
    expect(nextEndgame(ENDGAMES.at(-1)!.id, () => false)).toBe(ENDGAMES[0]);
    expect(nextEndgame(ENDGAMES[0].id, () => true)).toBeUndefined();
  });
});

describe('own endgames', () => {
  const review = (id: string, myResult: string, goal?: Goal) =>
    ({
      game: { id, myResult, playedAt: id },
      color: 'b',
      fact: { wSpoil: { ply: 9, goal: 'win' }, bSpoil: goal && { ply: 62, goal } },
    }) as unknown as MyReview;
  it('are those that ended worse than they stood, newest first', () => {
    const list = spoiledEndgames([
      review('1', 'loss', 'draw'),
      review('2', 'draw', 'win'),
      review('3', 'draw', 'draw'),
      review('4', 'win', 'win'),
      review('5', 'loss'),
    ]);
    expect(list.map((s) => [s.game.id, s.ply, s.goal])).toEqual([
      ['2', 61, 'win'],
      ['1', 61, 'draw'],
    ]);
  });
});
