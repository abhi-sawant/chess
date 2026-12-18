import type { Cls, Phase, Phases, PlyAnalysis } from '../types';

/** One game move with the engine output around it: everything a method needs to judge it. */
export interface MoveInput {
  /** 1-based */
  ply: number;
  color: 'w' | 'b';
  san: string;
  uci: string;
  /** legal moves in the position before */
  legalMoves: number;
  /** within the detected opening */
  isBook: boolean;
  before: PlyAnalysis;
  after: PlyAnalysis;
  /** plies of the deepest named opening position the game reaches (`isBook` is ply <= this) */
  bookPlies?: number;
  /** the mover's rating, when the game has one (the Chess.com-style method scales its expected points by it) */
  rating?: number;
}

export interface MoveJudgement {
  cls: Cls;
  /** win% lost by the mover, >= 0, on the method's own win% scale */
  loss: number;
  /** this move's own accuracy (the game accuracy is not always their plain mean) */
  accuracy: number;
  /** mover-perspective win% before / after the move, on the method's scale */
  winBefore: number;
  winAfter: number;
}

export type JudgedMove = MoveInput & MoveJudgement;

export interface MethodSummary {
  accuracy: { w: number; b: number };
  phases: Phases;
  phaseAccuracy: Record<Phase, { w: number | null; b: number | null }>;
  acpl: { w: number; b: number };
}

export interface ReviewScorer {
  /** Judge one move. `prev` is the move just before it (the opponent's), when there is one. */
  judge(m: MoveInput, prev?: JudgedMove): MoveJudgement;
  /** Game-level numbers. `plies[i]` is the position after i moves; `bookPlies` is the length of the detected opening. */
  summarize(moves: JudgedMove[], plies: PlyAnalysis[], bookPlies: number): MethodSummary;
}
