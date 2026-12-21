/** Number formats shared by the stats pages. */

export const fmtPct = (n: number) => `${n.toFixed(1)}%`;
/** A difference in percentage points, signed, with a real minus sign. */
export const fmtDiff = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n < 0 ? `−${(-n).toFixed(1)}` : '0.0');
export const games_ = (n: number) => `${n.toLocaleString()} game${n === 1 ? '' : 's'}`;

/** Green above expectation, red below, muted within a point (results data, so the result colours apply). */
export function diffTone(d: number | undefined) {
  if (d === undefined || Math.abs(d) < 1) return 'text-muted-foreground';
  return d > 0 ? 'text-ok' : 'text-destructive';
}
