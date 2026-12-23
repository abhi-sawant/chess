import { Chess, DEFAULT_POSITION } from 'chess.js';
import { uciToMove } from '../review/moves';
import { checkSetup, setupFromFen } from '../review/setup';

/** One game played out against the engine, from any position. Pure: the engine is in `useOpponent.ts`. */

export type Side = 'white' | 'black';
export const SIDE_NAME = { white: 'White', black: 'Black' } as const;
export const other = (s: Side): Side => (s === 'white' ? 'black' : 'white');
export const turnOf = (fen: string): Side => (fen.split(' ')[1] === 'b' ? 'black' : 'white');

/** What the player should get out of the position. */
export type Goal = 'win' | 'draw';

/**
 * Strengths on offer, as the engine's `UCI_Elo` (its own scale; 1320 is the lowest it takes). 0 is no limit.
 */
export const LEVELS = [1320, 1500, 1700, 1900, 2200, 2500, 0] as const;
export type Level = (typeof LEVELS)[number];
export const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);
export const levelLabel = (l: Level) => (l === 0 ? 'Full strength' : l === LEVELS[0] ? `${l} (weakest)` : String(l));

/** A draw is held after this many own moves, unless the engine is winning: the rest would be shuffling pieces. */
export const HOLD_MOVES = 30;
/** Centipawns from which the engine counts as winning, so that the draw isn't held yet. */
const HOLD_CP = 150;

export interface PlayedMove {
  uci: string;
  san: string;
  fen: string;
}

export interface PlayState {
  /** the position it started from */
  start: string;
  side: Side;
  goal?: Goal;
  moves: PlayedMove[];
  /** moves taken back so far */
  takenBack: number;
  resigned?: boolean;
  /** the engine's own evaluation at its last move, in centipawns (mate: ±10,000) */
  engineCp?: number;
}

export const startPlay = (start: string, side: Side, goal?: Goal): PlayState => ({
  start,
  side,
  goal,
  moves: [],
  takenBack: 0,
});

export const fenNow = (s: PlayState) => s.moves.at(-1)?.fen ?? s.start;
export const isMyMove = (i: number, s: PlayState) => (turnOf(s.start) === s.side) === (i % 2 === 0);
const mine = (s: PlayState) => s.moves.filter((_, i) => isMyMove(i, s)).length;

export type EndKind = 'checkmate' | 'stalemate' | 'material' | 'repetition' | 'fifty' | 'held' | 'resigned';
export interface End {
  kind: EndKind;
  /** null for a draw */
  winner: Side | null;
}

/** How the game ended; undefined while it goes on. A third repetition and the fifty-move rule end it by themselves. */
export function endOf(s: PlayState): End | undefined {
  if (s.resigned) return { kind: 'resigned', winner: other(s.side) };
  const c = new Chess(s.start);
  for (const m of s.moves) c.move(uciToMove(m.uci));
  if (c.isCheckmate()) return { kind: 'checkmate', winner: c.turn() === 'w' ? 'black' : 'white' };
  if (c.isStalemate()) return { kind: 'stalemate', winner: null };
  if (c.isInsufficientMaterial()) return { kind: 'material', winner: null };
  if (c.isThreefoldRepetition()) return { kind: 'repetition', winner: null };
  if (c.isDrawByFiftyMoves()) return { kind: 'fifty', winner: null };
  if (s.goal === 'draw' && mine(s) >= HOLD_MOVES && s.engineCp !== undefined && s.engineCp < HOLD_CP)
    return { kind: 'held', winner: null };
  return undefined;
}

/** Whether the goal was reached; a win is more than enough for a draw. */
export const goalMet = (goal: Goal, end: End, side: Side) =>
  end.winner === side || (goal === 'draw' && end.winner === null);

/** The state after a move of either side, or undefined for one that isn't legal. `cp`: what the engine thought of it. */
export function playMove(s: PlayState, uci: string, cp?: number): PlayState | undefined {
  const c = new Chess(fenNow(s));
  try {
    const m = c.move(uciToMove(uci));
    const move = { uci: m.from + m.to + (m.promotion ?? ''), san: m.san, fen: c.fen() };
    return { ...s, moves: [...s.moves, move], engineCp: cp ?? s.engineCp };
  } catch {
    return undefined;
  }
}

/** Where taking back leads: to before the player's last move. -1 when the player has not moved. */
const backTo = (s: PlayState) => {
  const last = s.moves.length - 1;
  return last < 0 ? -1 : isMyMove(last, s) ? last : last - 1;
};
export const canTakeBack = (s: PlayState) => !s.resigned && backTo(s) >= 0;
export function takeBack(s: PlayState): PlayState {
  if (!canTakeBack(s)) return s;
  return { ...s, moves: s.moves.slice(0, backTo(s)), takenBack: s.takenBack + 1, engineCp: undefined };
}

/** The game's moves as "31. Rd1 Ke7", one entry per move number. */
export function numbered(s: PlayState): { no: number; white?: string; black?: string }[] {
  const rows: { no: number; white?: string; black?: string }[] = [];
  let no = Number(s.start.split(' ')[5]) || 1;
  let white = turnOf(s.start) === 'white';
  for (const m of s.moves) {
    if (white) rows.push({ no, white: m.san });
    else {
      if (rows.length) rows[rows.length - 1].black = m.san;
      else rows.push({ no, black: m.san });
      no++;
    }
    white = !white;
  }
  return rows;
}

/**
 * A position from an address, made safe: Stockfish can crash on an impossible one. Undefined when it isn't a position
 * a game can go on from.
 */
export function playableFen(text: string): string | undefined {
  const setup = setupFromFen(text.replace(/_/g, ' '));
  const fen = setup && checkSetup(setup).fen;
  return fen && !new Chess(fen).isGameOver() ? fen : undefined;
}

/** The position of a game after `ply` moves. */
export function fenAfter(moves: string[], ply: number): string | undefined {
  const c = new Chess(DEFAULT_POSITION);
  try {
    for (const san of moves.slice(0, ply)) c.move(san);
    return c.fen();
  } catch {
    return undefined;
  }
}

/* ---------------- addresses ---------------- */

/** Plays a position from any board. */
export const playHref = (fen: string, side: Side) => `/play?fen=${fen.trim().replace(/\s+/g, '_')}&side=${side}`;

/** Plays a game of the library on from the position after `ply` moves. */
export const playGameHref = (id: string, ply: number, goal?: Goal) =>
  `/play?game=${encodeURIComponent(id)}&ply=${ply}${goal ? `&goal=${goal}` : ''}`;

export const playDrillHref = (id: string) => `/play?drill=${id}`;
