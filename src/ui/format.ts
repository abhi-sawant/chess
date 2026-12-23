/** Number formats shared by the stats pages. */

export const fmtPct = (n: number) => `${n.toFixed(1)}%`;
/** A difference in percentage points, signed, with a real minus sign. */
export const fmtDiff = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n < 0 ? `−${(-n).toFixed(1)}` : '0.0');
/** "1 mistake", "2 mistakes"; averages with `digits` decimals: "1.0 mistakes". */
export const count_ = (n: number, one: string, many = `${one}s`, digits = 0) => {
  const text = n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${text} ${n === 1 && !digits ? one : many}`;
};
export const games_ = (n: number) => count_(n, 'game');

/** Green above expectation, red below, muted within a point (results data, so the result colours apply). */
export function diffTone(d: number | undefined) {
  if (d === undefined || Math.abs(d) < 1) return 'text-muted-foreground';
  return d > 0 ? 'text-ok' : 'text-destructive';
}
