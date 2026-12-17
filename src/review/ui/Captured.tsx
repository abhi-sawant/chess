import { useMemo } from 'react';

const START_SET: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const GLYPH: Record<string, string> = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };

function countPieces(fen: string) {
  const board = fen.split(' ')[0];
  const count = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>,
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>,
  };
  for (const ch of board) {
    const t = ch.toLowerCase();
    if (!(t in START_SET)) continue;
    count[ch === t ? 'b' : 'w'][t]++;
  }
  return count;
}

/**
 * Pieces each side has captured (what the opponent is missing, compared to the position `from` or else a full set) and
 * the material balance.
 */
function material(fen: string, from?: string) {
  const count = countPieces(fen);
  const start = from ? countPieces(from) : { w: START_SET, b: START_SET };
  const captured = (by: 'w' | 'b') => {
    const other = by === 'w' ? 'b' : 'w';
    const opp = count[other];
    return (['q', 'r', 'b', 'n', 'p'] as const).flatMap(
      (t) => Array(Math.max(0, start[other][t] - opp[t])).fill(t) as string[],
    );
  };
  const sum = (c: Record<string, number>) => Object.entries(c).reduce((a, [t, n]) => a + VALUE[t] * n, 0);
  return { captured, diff: sum(count.w) - sum(count.b) };
}

/** What `color` has captured in this position, and by how much it is ahead. */
export default function Captured({ fen, from, color }: { fen: string; from?: string; color: 'w' | 'b' }) {
  const mat = useMemo(() => material(fen, from), [fen, from]);
  const ahead = color === 'w' ? mat.diff : -mat.diff;
  return (
    <span className="text-base tracking-[-2px] text-muted-foreground" title="Captured pieces">
      {mat.captured(color).map((p, i) => (
        <span key={i}>{GLYPH[p]}</span>
      ))}
      {ahead > 0 && <span className="text-xs text-muted-foreground"> +{ahead}</span>}
    </span>
  );
}
