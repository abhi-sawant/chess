import type { PvLine } from '../engine/parse';

export type Cls =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'book'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

/** Score from WHITE's perspective. */
export interface Score {
  cp?: number;
  mate?: number;
}

/** Raw engine output for one position (ply 0 = start, ply i = after i moves). */
export interface PlyAnalysis {
  fen: string;
  /** MultiPV lines, best first. Empty for terminal positions. */
  lines: PvLine[];
  /** Set instead of lines when the game is over there: white win% (100 mate, 0 mated, 50 draw). */
  terminalWhiteWin?: number;
}

export interface StoredReview {
  gameId: string;
  engine: string;
  depth: number;
  multipv: number;
  version: number;
  createdAt: string;
  plies: PlyAnalysis[];
  /** Per-side game accuracy, stored when the review finishes. Absent only if it could not be computed. */
  accuracy?: { white: number; black: number };
}

/** 2: full-length PVs (up to 20 plies). Version 1 reviews still render, with short lines. */
export const REVIEW_VERSION = 2;

/** MultiPV used by stored game reviews (single and bulk). */
export const REVIEW_MULTIPV = 3;

/** One engine candidate in a position: first move, its score (white perspective) and full line in UCI. */
export interface Candidate {
  uci: string;
  san: string;
  score: Score;
  pv: string[];
}

export interface MoveReview {
  ply: number; // 1-based
  color: 'w' | 'b';
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  cls: Cls;
  /** win% lost by the mover, >= 0 */
  loss: number;
  accuracy: number;
  /** mover-perspective win% before/after */
  winBefore: number;
  winAfter: number;
  scoreAfter: Score;
  bestUci?: string;
  bestSan?: string;
  /** score of the best line before the move (white perspective) */
  bestScore?: Score;
  /** engine's best line from fenBefore, UCI, starting with the best move */
  bestPv: string[];
  /** the played move followed by the engine's best reply line from fenAfter */
  playedPv: string[];
  /** MultiPV candidates from fenBefore, best first */
  alternatives: Candidate[];
}

export interface SideSummary {
  accuracy: number;
  counts: Record<Cls, number>;
}

export interface GameReview {
  moves: MoveReview[];
  /** evals per ply (index 0 = start position), white perspective */
  scores: Score[];
  /** white win% per ply */
  whiteWin: number[];
  white: SideSummary;
  black: SideSummary;
}

export const CLS_ORDER: Cls[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

/** The moves worth correcting: they get a better line in the move list and can be retried. */
export const ERROR_CLS: ReadonlySet<Cls> = new Set<Cls>(['inaccuracy', 'mistake', 'miss', 'blunder']);

export const CLS_LABEL: Record<Cls, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
  forced: 'Forced',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  miss: 'Miss',
  blunder: 'Blunder',
};
