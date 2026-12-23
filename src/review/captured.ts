const START_SET: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

type Count = Record<string, number>;

function countPieces(fen: string): { w: Count; b: Count } {
  const count = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Count, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Count };
  for (const ch of fen.split(' ')[0]) {
    const t = ch.toLowerCase();
    if (t in START_SET) count[ch === t ? 'b' : 'w'][t]++;
  }
  return count;
}

/**
 * Pieces each side has captured (what the opponent is missing, compared to the position `from` or else a full set), as
 * counts from queen to pawn, and the material balance. A piece beyond the starting set is a promoted pawn, not a pawn
 * that was taken.
 */
export function material(fen: string, from?: string) {
  const count = countPieces(fen);
  const start = from ? countPieces(from) : { w: START_SET, b: START_SET };
  const captured = (by: 'w' | 'b'): [piece: string, n: number][] => {
    const other = by === 'w' ? 'b' : 'w';
    const gone = (t: string) => start[other][t] - count[other][t];
    const promoted = ['q', 'r', 'b', 'n'].reduce((a, t) => a + Math.max(0, -gone(t)), 0);
    return ['q', 'r', 'b', 'n', 'p']
      .map((t): [string, number] => [t, gone(t) - (t === 'p' ? promoted : 0)])
      .filter(([, n]) => n > 0);
  };
  const sum = (c: Count) => Object.entries(c).reduce((a, [t, n]) => a + VALUE[t] * n, 0);
  return { captured, diff: sum(count.w) - sum(count.b) };
}
