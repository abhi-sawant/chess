/** One puzzle. `moves` are UCI; moves[0] is the opponent's move that sets the puzzle up. */
export interface Puzzle {
  id: string;
  /** position before moves[0] */
  fen: string;
  moves: string[];
  rating: number;
  rd: number;
  popularity: number;
  plays: number;
  themes: string[];
  /** lichess game the puzzle comes from */
  gameUrl?: string;
  /** opening tags, family first (lichess style, e.g. "Sicilian_Defense") */
  openings: string[];
  source: 'lichess' | 'mine';
  /** for `mine`: the reviewed game and ply of the mistake */
  gameId?: string;
  ply?: number;
  /** for `mine`: extra moves accepted as solutions to the last move (engine says equally good) */
  alsoOk?: string[];
}

/** Training angle: everything, one theme, one opening family, or puzzles from my games. */
export type Angle = 'mix' | 'mine' | `opening:${string}` | (string & {});

export type PuzzleMode = 'rated' | 'casual' | 'storm' | 'streak' | 'rush' | 'mine' | 'daily';

export interface PuzzleAttempt {
  id?: number;
  puzzleId: string;
  at: string;
  mode: PuzzleMode;
  solved: boolean;
  /** used a hint or viewed the solution */
  hinted: boolean;
  ms: number;
  puzzleRating: number;
  themes: string[];
  fen: string;
  /** the setup move, for history thumbnails */
  firstMove: string;
  ratingBefore?: number;
  ratingAfter?: number;
  vote?: 1 | -1;
  runId?: number;
}

export type RunMode = 'storm' | 'streak' | 'rush3' | 'rush5' | 'survival';

export interface PuzzleRun {
  id?: number;
  mode: RunMode;
  at: string;
  score: number;
  moves: number;
  errors: number;
  bestCombo: number;
  highest: number;
  ms: number;
  puzzles: { id: string; rating: number; solved: boolean }[];
}

/** Glicko-2 state. */
export interface Glicko {
  rating: number;
  rd: number;
  vol: number;
  games: number;
}
