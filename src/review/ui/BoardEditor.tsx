import { useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from '../../ui/Icon';
import Board, { type BoardArrow } from '../Board';
import { pieceUrl } from '../pieces';
import { emptySetup, setupToFen, type Setup } from '../setup';
import { TREE_BOARD } from './treeLayout';
import { cn } from '@/lib/utils';

interface Props {
  pieces: Setup['pieces'];
  onPieces: (pieces: Setup['pieces']) => void;
  turn: 'w' | 'b';
  orientation: 'white' | 'black';
  arrows: BoardArrow[];
  /** shown left of the board: the evaluation bar */
  children?: ReactNode;
}

const FILES = 'abcdefgh';
const NAMES: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const pieceName = (p: string) => `${p < 'a' ? 'White' : 'Black'} ${NAMES[p.toLowerCase()]}`;

const ERASE = 'erase';
const TOOL =
  'flex size-10 review-short:size-8 cursor-pointer touch-none items-center justify-center rounded-lg border-0 p-0.5 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-3 aria-pressed:ring-primary';

/**
 * The board while a position is set up: drag pieces from the trays onto it, around on it, or off it to remove them.
 * Clicking a tray piece (or the eraser) picks it up as a tool instead, and each square clicked then gets it.
 */
export default function BoardEditor({ pieces, onPieces, turn, orientation, arrows, children }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ piece: string; from?: string; x: number; y: number; size: number } | null>(null);

  const squareAt = (x: number, y: number): string | undefined => {
    const r = boardRef.current?.getBoundingClientRect();
    if (!r) return undefined;
    const col = Math.floor(((x - r.left) / r.width) * 8);
    const row = Math.floor(((y - r.top) / r.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return undefined;
    return orientation === 'white' ? FILES[col] + (8 - row) : FILES[7 - col] + (row + 1);
  };

  const without = (sq?: string) => Object.fromEntries(Object.entries(pieces).filter(([k]) => k !== sq));
  const erase = (sq: string) => {
    if (pieces[sq]) onPieces(without(sq));
  };
  const applyTool = (sq: string) => {
    if (!tool) return;
    // the same piece again takes it off, so a slip is undone with a second click
    if (tool === ERASE || pieces[sq] === tool) erase(sq);
    else onPieces({ ...pieces, [sq]: tool });
  };

  /** Follow the pointer until it is released; a press that doesn't move is a click. */
  const press = (e: RPointerEvent, piece: string, from: string | undefined, onClick: () => void) => {
    const { pointerId, clientX, clientY } = e;
    const size = (boardRef.current?.clientWidth ?? 400) / 8;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      moved ||= Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > 5;
      if (moved) setDrag({ piece, from, x: ev.clientX, y: ev.clientY, size });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setDrag(null);
      if (ev.type === 'pointercancel') return;
      if (!moved) {
        onClick();
        return;
      }
      const to = squareAt(ev.clientX, ev.clientY);
      if (to !== from) onPieces(to ? { ...without(from), [to]: piece } : without(from));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const toggle = (t: string) => setTool((cur) => (cur === t ? null : t));
  const tray = (color: 'w' | 'b', withEraser: boolean) => (
    <div className="flex items-center justify-center gap-1 py-1 review-short:order-1 review-short:flex-col review-short:py-0">
      {[...'kqrbnp'].map((t) => {
        const p = color === 'w' ? t.toUpperCase() : t;
        return (
          <button
            key={p}
            type="button"
            // board colours, so that both piece colours show in both themes
            className={cn(TOOL, 'bg-board-dark hover:bg-board-light')}
            aria-pressed={tool === p}
            aria-label={pieceName(p)}
            title={pieceName(p)}
            onPointerDown={(e) => e.button === 0 && press(e, p, undefined, () => toggle(p))}
            // the pointer is handled above; this is Enter and Space
            onClick={(e) => e.detail === 0 && toggle(p)}
          >
            <img src={pieceUrl(p)} alt="" draggable={false} className="size-full" />
          </button>
        );
      })}
      {withEraser ? (
        <button
          type="button"
          className={cn(TOOL, 'bg-muted text-foreground hover:bg-accent')}
          aria-pressed={tool === ERASE}
          aria-label="Remove pieces"
          title="Remove pieces"
          onClick={() => toggle(ERASE)}
        >
          <Icon name="erase" />
        </button>
      ) : (
        <span className="size-10 review-short:size-8" /> // keeps the two trays aligned
      )}
    </div>
  );

  const shown = drag?.from ? without(drag.from) : pieces;
  return (
    <div className="review-short:flex review-short:gap-1.5">
      {tray(orientation === 'white' ? 'b' : 'w', false)}
      <div className="flex gap-2">
        {children}
        <div
          ref={boardRef}
          // every touch places, drags or removes a piece, so none of them scrolls the page
          className={cn(TREE_BOARD, 'touch-none self-start', tool ? 'cursor-crosshair' : 'cursor-grab')}
          onPointerDown={(e) => {
            const sq = e.button === 0 ? squareAt(e.clientX, e.clientY) : undefined;
            if (!sq) return;
            if (pieces[sq] && tool !== ERASE) press(e, pieces[sq], sq, () => applyTool(sq));
            else applyTool(sq);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            const sq = squareAt(e.clientX, e.clientY);
            if (sq) erase(sq);
          }}
        >
          <Board
            fen={setupToFen({ ...emptySetup(), pieces: shown, turn })}
            orientation={orientation}
            arrows={drag ? [] : arrows}
          />
        </div>
      </div>
      {tray(orientation === 'white' ? 'w' : 'b', true)}
      {drag &&
        createPortal(
          <img
            src={pieceUrl(drag.piece)}
            alt=""
            className="pointer-events-none fixed top-0 left-0 z-50 max-w-none"
            style={{
              width: drag.size,
              height: drag.size,
              transform: `translate(${drag.x - drag.size / 2}px, ${drag.y - drag.size / 2}px) scale(1.15)`,
            }}
          />,
          document.body,
        )}
    </div>
  );
}
