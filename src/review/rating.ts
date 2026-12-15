import type { GameReview, MoveReview, Score } from './types';

// Rough accuracy → playing-strength curve. Single games are noisy; the UI labels this an estimate.
// Low end anchored on real data: in 746 rapid player-sides with Chess.com accuracies (414-1021 Elo, median ~630) the
// median game scored ~71, so ~70 maps to ~650. Accuracy hardly separates players that close in rating (r = 0.11), and
// there is no data above ~1000, so the part above 75 is an unvalidated extrapolation.
const CURVE: [number, number][] = [
  [0, 100],
  [40, 250],
  [50, 350],
  [60, 500],
  [70, 650],
  [75, 800],
  [80, 1000],
  [85, 1300],
  [90, 1700],
  [93, 2000],
  [95, 2250],
  [97, 2600],
  [99, 2950],
  [100, 3100],
];

export function estimateRating(accuracy: number): number {
  const a = Math.max(0, Math.min(100, accuracy));
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i];
    const [x0, y0] = CURVE[i - 1];
    if (a <= x1) return Math.round((y0 + ((a - x0) / (x1 - x0)) * (y1 - y0)) / 50) * 50;
  }
  return CURVE[CURVE.length - 1][1];
}

/** centipawns from white's view, mates as ±1000 */
export function cpOf(s: Score | undefined): number {
  if (!s) return 0;
  if (s.mate !== undefined) return s.mate > 0 ? 1000 : s.mate < 0 ? -1000 : 0;
  return Math.max(-1000, Math.min(1000, s.cp ?? 0));
}

/** centipawn loss of one move from the mover's view (lichess caps each at 1000) */
export function moveCpLoss(m: MoveReview, scoreBefore: Score): number {
  const sign = m.color === 'w' ? 1 : -1;
  return Math.max(0, Math.min(1000, sign * (cpOf(scoreBefore) - cpOf(m.scoreAfter))));
}

/** Average centipawn loss per side. */
export function acpl(review: GameReview, color: 'w' | 'b'): number {
  const mine = review.moves.filter((m) => m.color === color);
  if (!mine.length) return 0;
  const sum = mine.reduce((a, m) => a + moveCpLoss(m, m.bestScore ?? review.scores[m.ply - 1]), 0);
  return Math.round(sum / mine.length);
}
