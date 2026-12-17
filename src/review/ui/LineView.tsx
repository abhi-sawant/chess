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
  /** right-clicked the i-th move */
  onMenu?: (i: number, x: number, y: number) => void;
}

/** size of the mini-board preview (w-40) */
const PREVIEW = 160;

/** A clickable SAN line ("14. Nxe5 dxe5 15. Qh5+") with a mini-board preview on hover, like lichess. */
export default function LineView({ moves, orientation, onPick, active, max = 40, onMenu }: Props) {
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const shown = moves.slice(0, max);
  const h = hover !== null ? shown[hover.i] : undefined;
  return (
    <span className="text-sm" onMouseLeave={() => setHover(null)}>
      {shown.map((m, i) => (
        <span key={i} className="inline-block whitespace-nowrap">
          {moveLabel(m, i === 0) && (
            <span className="mr-0.5 text-xs text-muted-foreground">{moveLabel(m, i === 0).trim()}</span>
          )}
          <button
            className={cn(
              'inline cursor-pointer rounded-sm border border-transparent bg-transparent px-1 py-0 font-medium text-foreground hover:border-primary hover:bg-card',
              active === i && 'border-primary bg-accent font-semibold',
            )}
            data-active={active === i || undefined}
            onClick={() => onPick(i)}
            onContextMenu={(e) => {
              if (!onMenu) return;
              e.preventDefault();
              onMenu(i, e.clientX, e.clientY);
            }}
            onMouseEnter={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              // below the move, or above it when the preview would leave the window
              const y = r.bottom + PREVIEW + 12 > window.innerHeight ? r.top - PREVIEW - 6 : r.bottom + 6;
              setHover({ i, x: r.left + r.width / 2, y });
            }}
          >
            {m.san}
          </button>
        </span>
      ))}
      {moves.length > max && <span className="text-xs text-muted-foreground">…</span>}
      {h && hover && (
        <span
          className="pointer-events-none fixed z-20 w-40 rounded-sm shadow-pop"
          style={{ left: Math.min(window.innerWidth - 170, Math.max(4, hover.x - 80)), top: hover.y }}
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
