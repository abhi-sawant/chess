import { useState } from 'react';
import { cn } from '@/lib/utils';
import { MiniBoard } from '../Board';
import { moveLabel, type LineMove } from '../lines';

interface Props {
  moves: LineMove[];
  orientation: 'white' | 'black';
  /** clicked the i-th move of the line */
  onPick: (i: number) => void;
  /** index of a move to emphasise (e.g. the move being played through) */
  active?: number;
  max?: number;
}

/** A clickable SAN line ("14. Nxe5 dxe5 15. Qh5+") with a mini-board preview on hover, like lichess. */
export default function LineView({ moves, orientation, onPick, active, max = 40 }: Props) {
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const shown = moves.slice(0, max);
  const h = hover !== null ? shown[hover.i] : undefined;
  return (
    <span className="text-sm" onMouseLeave={() => setHover(null)}>
      {shown.map((m, i) => (
        <span key={i}>
          {moveLabel(m, i === 0) && (
            <span className="mr-0.5 text-xs text-muted-foreground">{moveLabel(m, i === 0).trim()}</span>
          )}
          <button
            className={cn(
              'inline cursor-pointer rounded-sm border border-transparent bg-transparent px-1 py-0 font-medium text-foreground hover:border-primary hover:bg-card',
              active === i && 'border-primary bg-card',
            )}
            onClick={() => onPick(i)}
            onMouseEnter={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setHover({ i, x: r.left + r.width / 2, y: r.bottom });
            }}
          >
            {m.san}
          </button>{' '}
        </span>
      ))}
      {moves.length > max && <span className="text-xs text-muted-foreground">…</span>}
      {h && hover && (
        <span
          className="pointer-events-none fixed z-20 w-40 rounded-sm shadow-pop"
          style={{ left: Math.min(window.innerWidth - 170, Math.max(4, hover.x - 80)), top: hover.y + 6 }}
        >
          <MiniBoard
            fen={h.fen}
            orientation={orientation}
            lastMove={{ from: h.uci.slice(0, 2), to: h.uci.slice(2, 4) }}
          />
        </span>
      )}
    </span>
  );
}
