import type { GameFact } from '../db/gameFacts';
import { groupScores, type ScoreRow } from './insights';

/** Results by how the game went: castling, when the queens came off, the endgame (db/shapeFacts.ts). */

/** Queens off by this half-move (move 20) count as an early trade. */
const EARLY = 40;

export const CASTLING = [
  ['sameSide', 'Same side'],
  ['opposite', 'Opposite sides'],
  ['onlyMe', 'Only you'],
  ['onlyOpp', 'Only the opponent'],
  ['nobody', 'Nobody'],
] as const;
export const QUEENS = [
  ['queensEarly', 'Off by move 20'],
  ['queensLate', 'Off later'],
  ['queensOn', 'Never off'],
] as const;
export const ENDGAMES = [
  ['endPawn', 'Pawns only'],
  ['endRook', 'Rooks'],
  ['endMinor', 'Bishops and knights'],
  ['endMixed', 'Mixed pieces'],
  ['endQueen', 'With queens'],
  ['endNone', 'No endgame'],
] as const;

export type ShapeKey = (typeof CASTLING | typeof QUEENS | typeof ENDGAMES)[number][0];

const castling = (g: GameFact): ShapeKey | undefined => {
  if (!g.shape || !g.myColor) return undefined;
  const { w, b } = g.shape;
  if (w && b) return w === b ? 'sameSide' : 'opposite';
  if (!w && !b) return 'nobody';
  return (g.myColor === 'white') === !!w ? 'onlyMe' : 'onlyOpp';
};
const queens = (g: GameFact): ShapeKey | undefined =>
  g.shape && (g.shape.q === undefined ? 'queensOn' : g.shape.q <= EARLY ? 'queensEarly' : 'queensLate');
const END = { pawn: 'endPawn', rook: 'endRook', minor: 'endMinor', mixed: 'endMixed', queen: 'endQueen' } as const;
const endgame = (g: GameFact): ShapeKey | undefined => g.shape && (g.shape.e ? END[g.shape.e] : 'endNone');

const GROUPS = [
  [CASTLING, castling],
  [QUEENS, queens],
  [ENDGAMES, endgame],
] as const;

export const SHAPES: readonly ShapeKey[] = GROUPS.flatMap(([order]) => order.map(([k]) => k));

/** The group's name in full, for the Games filter. */
export const SHAPE_LABEL: Record<ShapeKey, string> = {
  sameSide: 'Castled on the same side',
  opposite: 'Castled on opposite sides',
  onlyMe: 'Only you castled',
  onlyOpp: 'Only the opponent castled',
  nobody: 'Nobody castled',
  queensEarly: 'Queens off by move 20',
  queensLate: 'Queens off after move 20',
  queensOn: 'Queens stayed on',
  endPawn: 'Pawn endgame',
  endRook: 'Rook endgame',
  endMinor: 'Bishop and knight endgame',
  endMixed: 'Rook and minor piece endgame',
  endQueen: 'Queen endgame',
  endNone: 'No endgame',
};

export const hasShape = (g: GameFact, key: ShapeKey) => GROUPS.some(([, of]) => of(g) === key);

const rows = (games: GameFact[], [order, of]: (typeof GROUPS)[number]): ScoreRow[] => groupScores(games, of, order);
export const byShape = (games: GameFact[]) => ({
  castling: rows(games, GROUPS[0]),
  queens: rows(games, GROUPS[1]),
  endgames: rows(games, GROUPS[2]),
});
