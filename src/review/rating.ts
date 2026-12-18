import type { MoveInput } from './methods/types';
import type { ReviewMethod, Score } from './types';
import { scoreOfPly } from './winProbability';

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

/**
 * The curve above is anchored on Chess.com accuracies, which both the Chess.com-style and the original method track.
 * Lichess shows no such estimate, and its accuracy hardly follows rating: over 400 player-sides of lichess games
 * (rated 250-2300) the correlation was 0.29, the median accuracy only 65 at 400-800 and 81 above 2000.
 */
const CURVES: Record<ReviewMethod, [number, number][] | null> = {
  custom: CURVE,
  chesscom: CURVE,
  lichess: null,
};

/** Rough playing strength from one game's accuracy, on the curve of the method that counted it; null if it has none. */
export function estimateRating(method: ReviewMethod, accuracy: number): number | null {
  const curve = CURVES[method];
  if (!curve) return null;
  const a = Math.max(0, Math.min(100, accuracy));
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    const [x0, y0] = curve[i - 1];
    if (a <= x1) return Math.round((y0 + ((a - x0) / (x1 - x0)) * (y1 - y0)) / 50) * 50;
  }
  return curve[curve.length - 1][1];
}

/** centipawns from white's view, mates as ±1000 */
export function cpOf(s: Score | undefined): number {
  if (!s) return 0;
  if (s.mate !== undefined) return s.mate > 0 ? 1000 : s.mate < 0 ? -1000 : 0;
  return Math.max(-1000, Math.min(1000, s.cp ?? 0));
}

/**
 * Average centipawn loss per side, from the best line before each move and the eval after it. Each move counts at
 * most 1000 (as on lichess). Used by the Chess.com and original methods; lichess counts its own way.
 */
export function acplOf(moves: Pick<MoveInput, 'color' | 'before' | 'after'>[], color: 'w' | 'b'): number {
  const mine = moves.filter((m) => m.color === color);
  if (!mine.length) return 0;
  const sign = color === 'w' ? 1 : -1;
  const sum = mine.reduce((a, m) => {
    const best = m.before.lines[0];
    const before = best ? { cp: best.cp, mate: best.mate } : scoreOfPly(m.before);
    return a + Math.max(0, Math.min(1000, sign * (cpOf(before) - cpOf(scoreOfPly(m.after)))));
  }, 0);
  return Math.round(sum / mine.length);
}
