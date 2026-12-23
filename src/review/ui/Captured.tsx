import { useMemo } from 'react';
import { material } from '../captured';

const GLYPH: Record<string, string> = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };

/**
 * What `color` has captured in this position, and by how much it is ahead. Counts instead of repeated pieces, so the
 * line never wraps and the controls under the board stay where they are.
 */
export default function Captured({ fen, from, color }: { fen: string; from?: string; color: 'w' | 'b' }) {
  const mat = useMemo(() => material(fen, from), [fen, from]);
  const ahead = color === 'w' ? mat.diff : -mat.diff;
  return (
    <span className="flex shrink-0 items-center gap-1 text-base text-muted-foreground" title="Captured pieces">
      {mat.captured(color).map(([p, n]) => (
        <span key={p} className="inline-flex items-center">
          {GLYPH[p]}
          {n > 1 && <span className="text-xs tabular-nums">{n}</span>}
        </span>
      ))}
      {ahead > 0 && <span className="text-xs text-muted-foreground">+{ahead}</span>}
    </span>
  );
}
