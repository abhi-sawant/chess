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
  | 'blunder'
  /** no verdict: lichess judges only inaccuracies, mistakes and blunders */
  | 'none';

/**
 * How moves are classified and accuracy counted. The engine analysis is the same for all three, so a review can be
 * re-scored with another method without running the engine again.
 * - `lichess`: lichess's own formulas, ported from its source.
 * - `chesscom`: Chess.com's published move classes, with accuracy fitted to real Chess.com accuracies.
 * - `custom`: this app's original method (reviews made before methods existed have no `method` and use it).
 */
export type ReviewMethod = 'lichess' | 'chesscom' | 'custom';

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
  /** When the engine analysis was made: the sync change stamp. */
  createdAt: string;
  plies: PlyAnalysis[];
  /**
   * Both sides' game accuracy by every review method, all scored from the same `plies` when the review is saved. A
   * method is missing only if it could not be computed.
   */
  scores?: Partial<Record<ReviewMethod, SideAccuracy>>;
  /**
   * `SCORES_VERSION` when `scores` holds every method as scored now (indexed: the background filler finds the reviews
   * without it). Absent on reviews saved before scores were stored.
   */
  scored?: number;
  /** Before `scores`: one accuracy, by `method` (absent: `custom`). Read only for such older reviews. */
  accuracy?: SideAccuracy;
  method?: ReviewMethod;
}

export type SideAccuracy = { white: number; black: number };

/**
 * Bump when a method's game accuracy changes: every review's `scores` are then worked out again in the background, from
 * the stored analysis (no engine). 2: games that ended by repetition or the fifty-move rule end in a draw.
 */
export const SCORES_VERSION = 2;

/**
 * Bump when the fields of `ReviewFact` (reviewFacts.ts) or how they are worked out change: every fact is then built
 * again from its review.
 */
export const REVIEW_FACTS_VERSION = 5;

/** A review's saved accuracy by one method, if it has one (older reviews: only the method they were scored with). */
export function savedAccuracy(r: StoredReview, method: ReviewMethod): SideAccuracy | undefined {
  return r.scores?.[method] ?? ((r.method ?? 'custom') === method ? r.accuracy : undefined);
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

export type Phase = 'opening' | 'middlegame' | 'endgame';

export interface Phases {
  /** first ply (1-based move index) of the middlegame, or null if the game never left the opening */
  middlegame: number | null;
  /** first ply of the endgame, or null */
  endgame: number | null;
}

export interface GameReview {
  method: ReviewMethod;
  moves: MoveReview[];
  /** evals per ply (index 0 = start position), white perspective */
  scores: Score[];
  /** white win% per ply */
  whiteWin: number[];
  white: SideSummary;
  black: SideSummary;
  /** where the middlegame and endgame start, as the method divides the game */
  phases: Phases;
  /** each side's accuracy per phase; null when the side made no move there (or the method gives none) */
  phaseAccuracy: Record<Phase, { w: number | null; b: number | null }>;
  /** average centipawn loss per side, as the method counts it */
  acpl: { w: number; b: number };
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
  none: '',
};
