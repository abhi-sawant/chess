/**
 * Calibrated against Chess.com's own game accuracies: 59 of the user's rapid games (118 player-sides) were
 * analysed with the shipped engine settings (Lite, depth 16, MultiPV 3) and the constants below were fitted
 * on half of them. Mean absolute error vs Chess.com fell from ~8.4 to ~5.9 points and the +3.8 bias went to ~0;
 * the held-out half scored the same, so it is not overfitted. About 6 points is the floor: depth-16 Lite evals are
 * noisy and Chess.com's formula is proprietary, so treat the number as an estimate.
 *
 * Re-checked on the 73 newest rapid games (146 sides, same engine settings): the first fit was ~1.4 points low overall
 * and ~5 low on high-accuracy games, so the curve was eased from 0.174 to 0.15 (bias ~+0.5, MAE ~5.3, the best a single
 * steepness gives; a linear correction on top only got MAE to ~4.9 with large intercepts, not worth it).
 *
 * Two things differ from lichess's formula, and both mattered:
 * - The per-move curve is ~3.4x steeper. Shallow search under-reports big swings, and Chess.com punishes small slips more.
 * - The game score is a plain mean of move accuracies. Lichess's volatility-weighted + harmonic mean tracked
 *   Chess.com poorly (r 0.7 vs 0.86 for the plain mean); the harmonic mean in particular let one blunder dominate.
 */
const DECAY = 0.15;

/** Accuracy of one move from its win% loss (0..100). */
export function moveAccuracy(loss: number): number {
  const a = 103.1668 * Math.exp(-DECAY * Math.max(0, loss)) - 3.1668;
  return Math.max(0, Math.min(100, a));
}

/** Accuracy of one side: the mean of that side's move accuracies. */
export function gameAccuracy(accs: number[]): number {
  if (accs.length === 0) return 100;
  return accs.reduce((a, b) => a + b, 0) / accs.length;
}
