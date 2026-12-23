// Guess the move: play through a reviewed game and find each move of one side. Every guess is judged by the stored
// analysis alone, so nothing waits for the engine.
import { Chess } from 'chess.js';
import { judgeByWin } from '../review/retry';
import type { GameReview, MoveReview } from '../review/types';
import { moverPct, winPct } from '../review/winProbability';

/** `unknown`: not among the stored lines, and the weakest of those is still a good move, so it can't be told */
export type GuessVerdict = 'best' | 'good' | 'bad' | 'unknown';

/** The moves to guess: of one side, after the opening book, where there was a choice. */
export const guessable = (review: GameReview, side: 'w' | 'b', bookPlies: number): MoveReview[] =>
  review.moves.filter((m) => m.color === side && m.ply > bookPlies && !!m.bestUci && m.alternatives.length > 1);

export function judgeGuess(m: MoveReview, uci: string): GuessVerdict {
  if (uci === m.bestUci) return 'best';
  const by = (alt: MoveReview['alternatives'][number]) => judgeByWin(m.winBefore, moverPct(winPct(alt.score), m.color));
  const stored = m.alternatives.find((a) => a.uci === uci);
  if (stored) return by(stored);
  if (uci === m.uci) return judgeByWin(m.winBefore, m.winAfter);
  const c = new Chess(m.fenBefore);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (c.isCheckmate()) return 'best';
  // the engine keeps its best lines: any other move is at most as good as the last of them
  return by(m.alternatives[m.alternatives.length - 1]) === 'bad' ? 'bad' : 'unknown';
}

const POINTS = { best: 1, good: 0.5, bad: 0 };

export interface GuessScore {
  best: number;
  good: number;
  bad: number;
  unknown: number;
  /** points in percent of those possible, without the unknown ones; undefined when none counted */
  pct?: number;
  /** the same for the moves played in the game, over the same positions */
  gamePct?: number;
  /** the moves guessed badly */
  missed: { move: MoveReview; uci: string }[];
}

export function guessScore(moves: MoveReview[], guesses: string[]): GuessScore {
  const out: GuessScore = { best: 0, good: 0, bad: 0, unknown: 0, missed: [] };
  let mine = 0;
  let game = 0;
  guesses.forEach((uci, i) => {
    const move = moves[i];
    const verdict = judgeGuess(move, uci);
    out[verdict]++;
    if (verdict === 'unknown') return;
    if (verdict === 'bad') out.missed.push({ move, uci });
    mine += POINTS[verdict];
    const played = judgeGuess(move, move.uci);
    game += played === 'unknown' ? 0 : POINTS[played];
  });
  const counted = out.best + out.good + out.bad;
  if (counted) {
    out.pct = Math.round((mine / counted) * 100);
    out.gamePct = Math.round((game / counted) * 100);
  }
  return out;
}

// ---- the last game, left half-way or finished; one game at a time

const KEY = 'chess-stats:guess';
export interface SavedGuess {
  gameId: string;
  /** the review the guesses belong to: another one may have other moves to guess */
  review: string;
  side: 'w' | 'b';
  guesses: string[];
}

export function loadGuess(): SavedGuess | undefined {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedGuess | null;
    return g && Array.isArray(g.guesses) ? g : undefined;
  } catch {
    return undefined;
  }
}
export function saveGuess(g: SavedGuess | undefined): void {
  try {
    if (g) localStorage.setItem(KEY, JSON.stringify(g));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage full or off: it just isn't kept */
  }
}
