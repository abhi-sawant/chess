import type { PartialDate } from '../import/dates';
import type { ReviewCard } from '../openings/drill';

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
  /** for `mine`: the game it comes from, and the move played there instead */
  from?: { opponent?: string; playedAt: string; partialDate?: PartialDate; played: string };
  /** for `mine`: up to three half-moves of the game before `fen`, and the position they start from */
  before?: { fen: string; moves: string[] };
  /** for `mine`: extra moves accepted as solutions to the last move (engine says equally good) */
  alsoOk?: string[];
  /** for `mine`: what the review knows about other first moves; any other move is a question for the engine (judge.ts) */
  judged?: {
    /** win% of the best line for the solver */
    win: number;
    /** weaker than the best move, but good */
    good: string[];
    bad: string[];
  };
}

/** Training angle: everything, one theme, one opening family, or puzzles from my games. */
export type Angle = 'mix' | 'mine' | `opening:${string}` | (string & {});

export type PuzzleMode = 'rated' | 'casual' | 'storm' | 'streak' | 'rush' | 'mine' | 'daily' | 'review' | 'set';

export interface PuzzleAttempt {
  id?: number;
  puzzleId: string;
  at: string;
  mode: PuzzleMode;
  /** played to the end without a wrong move. Attempts saved before 3.0 are false too when a hint was used */
  solved: boolean;
  /** used a hint or viewed the solution: never counts as a clean solve */
  hinted: boolean;
  ms: number;
  puzzleRating: number;
  themes: string[];
  fen: string;
  /** the setup move, for history thumbnails */
  firstMove: string;
  ratingBefore?: number;
  ratingAfter?: number;
  /** 1: saved by the user (**Save puzzle**). Before 3.0 it was a thumb up or, no longer used, down (-1) */
  vote?: 1 | -1;
  runId?: number;
  /** the whole line (UCI, space separated), so the puzzle can be opened when its file can't be found */
  moves?: string;
  /** sync key of its run while that run hasn't arrived from the server yet (sync/kinds.ts); then `runId` */
  runKey?: string;
  /** rated: how sure the puzzle's rating was, and the share of the change that counted (absent = all of it) */
  puzzleRd?: number;
  weight?: number;
  /** rated: the full rating state after it, so that attempts of two devices can be put together (rating.ts) */
  glicko?: Glicko;
  /** daily: the local day whose puzzle it was; it can be finished after midnight */
  day?: string;
}

/**
 * A puzzle that was missed or needed a hint, on the same spaced repetition as the opening trainer (cards.ts). Synced
 * and backed up; `updatedAt` is the sync stamp.
 */
export interface PuzzleCard extends ReviewCard {
  /** puzzle id */
  id: string;
  rating: number;
  /** absent on a card made from an old attempt, which didn't save the line: looked up when its turn comes */
  puzzle?: Puzzle;
  /** made from an attempt that was there before cards were */
  old?: boolean;
  /** it no longer comes back (`due` is then never): solved often enough, or taken off by the user */
  off?: 'known' | 'stopped';
}

/** One puzzle of a set in one cycle. `ok`: solved without a miss or a hint. */
export interface SetResult {
  ok: boolean;
  ms: number;
}
export interface SetCycle {
  /** when its first puzzle was played */
  at: string;
  /** in the order of the set's puzzles, as far as it got */
  results: SetResult[];
}
/** A fixed set of puzzles, repeated in cycles (sets.ts). Synced and backed up; `updatedAt` is the sync stamp. */
export interface PuzzleSet {
  id: string;
  /** what it was made from: `mix` or a theme, near this rating */
  angle: string;
  target: number;
  createdAt: string;
  updatedAt: string;
  puzzles: Puzzle[];
  cycles: SetCycle[];
}

export type RunMode = 'storm' | 'streak' | 'rush3' | 'rush5' | 'survival';

export interface RunPuzzle {
  id: string;
  rating: number;
  solved: boolean;
  /** skipped (Streak): neither solved nor missed */
  skipped?: boolean;
  /** missed: the position, the right move and the move played there (UCI) */
  miss?: { fen: string; best: string; played: string };
}

export interface PuzzleRun {
  id?: number;
  mode: RunMode;
  /** when the run started; `mode` + `at` identify a run, also between devices */
  at: string;
  score: number;
  moves: number;
  errors: number;
  bestCombo: number;
  highest: number;
  ms: number;
  puzzles: RunPuzzle[];
  /** counts the saves: a run is saved after every puzzle, and sync sees a new `rev` as a change (absent = 1) */
  rev?: number;
  /** an untimed run that isn't over: it can be resumed */
  open?: boolean;
  /** open runs: the puzzle on the board, so leaving can't swap it for another */
  current?: Puzzle;
}

/** Glicko-2 state. */
export interface Glicko {
  rating: number;
  rd: number;
  vol: number;
  games: number;
}
