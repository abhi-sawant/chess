/** Accuracy of one move from its win% loss (lichess formula). */
export function moveAccuracy(loss: number): number {
  const a = 103.1668 * Math.exp(-0.04354 * Math.max(0, loss)) - 3.1669 + 1; // +1 uncertainty bonus
  return Math.max(0, Math.min(100, a));
}

const stdev = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};

/**
 * Game accuracy for one side: mean of a volatility-weighted mean and a harmonic mean.
 * `accs` are that side's move accuracies in order; `whiteWin` is the white win% per ply (len = plies + 1);
 * `startIdx` is the index into whiteWin of the position before this side's first move.
 */
export function gameAccuracy(accs: number[], whiteWin: number[], startIdx: number): number {
  if (accs.length === 0) return 100;
  const win = Math.max(2, Math.min(8, Math.floor(whiteWin.length / 10)));
  const weights = accs.map((_, k) => {
    const centre = startIdx + 2 * k;
    const from = Math.max(0, centre - Math.floor(win / 2));
    const slice = whiteWin.slice(from, from + win);
    const sd = slice.length > 1 ? stdev(slice) : 0;
    return Math.max(0.5, Math.min(12, sd));
  });
  const wSum = weights.reduce((a, b) => a + b, 0);
  const weighted = accs.reduce((a, v, k) => a + v * weights[k], 0) / wSum;
  const harmonic = accs.length / accs.reduce((a, v) => a + 1 / Math.max(v, 1), 0);
  return (weighted + harmonic) / 2;
}
