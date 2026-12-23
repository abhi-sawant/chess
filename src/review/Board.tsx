import { Chess, type Square } from 'chess.js';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Shape } from '../db/schema';
import { cn } from '@/lib/utils';
import { ARROW } from './arrows';
import { CLS_STYLE } from './clsStyle';
import { pieceUrl } from './pieces';
import type { Cls } from './types';

// tokens in styles.css: the board colour chosen in Settings
const SQ = {
  light: 'var(--sq-light)',
  dark: 'var(--sq-dark)',
  hlLight: 'var(--sq-hl-light)',
  hlDark: 'var(--sq-hl-dark)',
};

const BRUSH: Record<Shape['brush'], string> = {
  green: 'var(--brush-green)',
  red: 'var(--brush-red)',
  blue: 'var(--brush-blue)',
  yellow: 'var(--brush-yellow)',
};

export interface BoardArrow {
  from: string;
  to: string;
  color?: string;
  width?: number;
  opacity?: number;
}

export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: { from: string; to: string };
  arrows?: BoardArrow[];
  badge?: { square: string; cls: Cls };
  /** user-drawn arrows and circles; drawing one again removes it, a left click never does */
  shapes?: Shape[];
  onShapes?: (shapes: Shape[]) => void;
  /** when set, pieces of `movable` side (or the side to move) can be moved; called with UCI */
  onMove?: (uci: string) => void;
  movable?: 'w' | 'b' | 'both';
  /** extra square highlights, e.g. a retry attempt */
  marks?: { square: string; color: string }[];
  coordinates?: boolean;
  onWheelStep?: (dir: 1 | -1) => void;
  /**
   * instead of `onMove`, where the board doesn't show the position that is played in: called with the square pressed,
   * and with the one a piece was dragged to
   */
  onSquare?: (square: string) => void;
}

const FILES = 'abcdefgh';

function parseFen(fen: string): (string | null)[][] {
  return fen
    .split(' ')[0]
    .split('/')
    .map((row) => {
      const out: (string | null)[] = [];
      for (const ch of row) {
        if (/\d/.test(ch)) for (let i = 0; i < Number(ch); i++) out.push(null);
        else out.push(ch);
      }
      return out;
    });
}

interface Tracked {
  ids: Map<string, { id: number; p: string }>;
  next: number;
}

/** Gives every piece an id that survives moves: a piece keeps its id on the same square, else it takes one from a
 *  vanished piece of the same kind (nearest first), else it is new (promotion). */
function trackPieces(grid: (string | null)[][], prev: Tracked | null): Tracked {
  const ids = new Map<string, { id: number; p: string }>();
  let next = prev?.next ?? 0;
  const fresh: { sq: string; p: string }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (!p) continue;
      const sq = FILES[f] + (8 - r);
      const old = prev?.ids.get(sq);
      if (old && old.p === p) ids.set(sq, old);
      else fresh.push({ sq, p });
    }
  }
  const free = prev ? [...prev.ids].filter(([sq, v]) => !ids.has(sq) || ids.get(sq)!.id !== v.id) : [];
  const dist = (a: string, b: string) =>
    Math.hypot(FILES.indexOf(a[0]) - FILES.indexOf(b[0]), Number(a[1]) - Number(b[1]));
  for (const n of fresh) {
    let best = -1;
    for (let i = 0; i < free.length; i++) {
      if (free[i][1].p === n.p && (best < 0 || dist(free[i][0], n.sq) < dist(free[best][0], n.sq))) best = i;
    }
    if (best >= 0) ids.set(n.sq, free.splice(best, 1)[0][1]);
    else ids.set(n.sq, { id: next++, p: n.p });
  }
  return { ids, next };
}

function brushFor(e: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): Shape['brush'] {
  const alt = e.altKey || e.metaKey;
  if (e.shiftKey && alt) return 'yellow';
  if (e.shiftKey || e.ctrlKey) return 'red';
  if (alt) return 'blue';
  return 'green';
}

function arrowEl(
  a: { x: number; y: number },
  b: { x: number; y: number },
  color: string,
  width = 16,
  opacity = 0.85,
  key?: string,
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const head = width * 2.1;
  const tipX = b.x - ux * 6;
  const tipY = b.y - uy * 6;
  const baseX = tipX - ux * head;
  const baseY = tipY - uy * head;
  const hw = width * 1.5;
  return (
    <g key={key} opacity={opacity} pointerEvents="none">
      <line
        x1={a.x + ux * 18}
        y1={a.y + uy * 18}
        x2={baseX}
        y2={baseY}
        stroke={color}
        strokeWidth={width}
        strokeLinecap="round"
      />
      <polygon
        fill={color}
        points={`${tipX},${tipY} ${baseX - uy * hw},${baseY + ux * hw} ${baseX + uy * hw},${baseY - ux * hw}`}
      />
    </g>
  );
}

export default function Board({
  fen,
  orientation,
  lastMove,
  arrows = [],
  badge,
  shapes = [],
  onShapes,
  onMove,
  movable,
  marks = [],
  coordinates = true,
  onWheelStep,
  onSquare,
}: BoardProps) {
  const grid = useMemo(() => parseFen(fen), [fen]);
  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return null;
    }
  }, [fen]);
  const flip = orientation === 'black';
  // Piece identities, so a piece that moves keeps its element and slides to the new square.
  const [track, setTrack] = useState(() => trackPieces(grid, null));
  const [trackFen, setTrackFen] = useState(fen);
  if (fen !== trackFen) {
    setTrackFen(fen);
    setTrack(trackPieces(grid, track));
  }
  // A piece dropped by the user is already where it was released: don't glide it again.
  const [skipAnim, setSkipAnim] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: string; x: number; y: number; moved: boolean } | null>(null);
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null);
  const [drawing, setDrawing] = useState<{ from: string; to: string; brush: Shape['brush'] } | null>(null);

  useEffect(() => {
    setSelected(null);
    setDrag(null);
    setPromo(null);
    const t = requestAnimationFrame(() => setSkipAnim(false));
    return () => cancelAnimationFrame(t);
  }, [fen]);

  useEffect(() => {
    if (!promo) return;
    const fn = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPromo(null);
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [promo]);

  // native listener so the page doesn't scroll while stepping through moves
  const wheelStep = useEffectEvent((dir: 1 | -1) => onWheelStep?.(dir));
  const hasWheel = Boolean(onWheelStep);
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !hasWheel) return;
    let last = 0;
    const fn = (e: WheelEvent) => {
      e.preventDefault();
      const now = performance.now();
      if (Math.abs(e.deltaY) < 4 || now - last < 90) return;
      last = now;
      wheelStep(e.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener('wheel', fn, { passive: false });
    return () => el.removeEventListener('wheel', fn);
  }, [hasWheel]);

  const centre = (sq: string) => {
    const f = FILES.indexOf(sq[0]);
    const r = 8 - Number(sq[1]);
    return { x: ((flip ? 7 - f : f) + 0.5) * 100, y: ((flip ? 7 - r : r) + 0.5) * 100 };
  };

  const toBoard = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: ((clientX - rect.left) / rect.width) * 800, y: ((clientY - rect.top) / rect.height) * 800 };
  };
  const squareAt = (x: number, y: number): string | null => {
    const dx = Math.floor(x / 100);
    const dy = Math.floor(y / 100);
    if (dx < 0 || dx > 7 || dy < 0 || dy > 7) return null;
    const f = flip ? 7 - dx : dx;
    const r = flip ? 7 - dy : dy;
    return FILES[f] + (8 - r);
  };

  const turn = chess?.turn();
  const canMove = (sq: string) => {
    if (!onMove || !chess) return false;
    const p = chess.get(sq as Square);
    if (!p || p.color !== turn) return false;
    return movable === undefined || movable === 'both' || movable === p.color;
  };
  const targets = useMemo(() => {
    if (!selected || !chess) return new Map<string, boolean>();
    const m = new Map<string, boolean>();
    for (const mv of chess.moves({ square: selected as Square, verbose: true })) m.set(mv.to, Boolean(mv.captured));
    return m;
  }, [selected, chess]);

  // A finger on a piece that can move, or on a square it can go to, plays; anywhere else it scrolls the page.
  const grabs = useEffectEvent((t: Touch) => {
    const p = toBoard(t.clientX, t.clientY);
    const sq = squareAt(p.x, p.y);
    return !!promo || (!!sq && (canMove(sq) || targets.has(sq)));
  });
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const fn = (e: TouchEvent) => {
      if (e.touches.length === 1 && grabs(e.touches[0])) e.preventDefault();
    };
    el.addEventListener('touchstart', fn, { passive: false });
    return () => el.removeEventListener('touchstart', fn);
  }, []);

  const tryMove = (from: string, to: string) => {
    if (!chess || !onMove) return false;
    const legal = chess.moves({ square: from as Square, verbose: true }).filter((m) => m.to === to);
    if (!legal.length) return false;
    if (legal.some((m) => m.promotion)) {
      setPromo({ from, to });
      return true;
    }
    onMove(from + to);
    setSelected(null);
    return true;
  };

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    const p = toBoard(e.clientX, e.clientY);
    const sq = squareAt(p.x, p.y);
    if (!sq) return;
    if (e.button === 2) {
      if (onShapes) {
        setDrawing({ from: sq, to: sq, brush: brushFor(e) });
        // the release must reach the board wherever it happens
        svgRef.current?.setPointerCapture?.(e.pointerId);
      }
      return;
    }
    if (e.button !== 0) return;
    if (onSquare) {
      onSquare(sq);
      setDrag({ from: sq, x: p.x, y: p.y, moved: false });
      if (e.pointerType === 'mouse') svgRef.current?.setPointerCapture?.(e.pointerId);
      return;
    }
    if (promo) return;
    if (selected && selected !== sq && targets.has(sq)) {
      tryMove(selected, sq);
      return;
    }
    if (canMove(sq)) {
      setSelected(sq);
      setDrag({ from: sq, x: p.x, y: p.y, moved: false });
      svgRef.current?.setPointerCapture?.(e.pointerId);
    } else {
      setSelected(null);
    }
  };

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (drawing) {
      if (!(e.buttons & 2)) {
        setDrawing(null); // the release was missed
        return;
      }
      const p = toBoard(e.clientX, e.clientY);
      const sq = squareAt(p.x, p.y);
      if (sq && sq !== drawing.to) setDrawing({ ...drawing, to: sq });
      return;
    }
    if (!drag) return;
    const p = toBoard(e.clientX, e.clientY);
    setDrag({
      ...drag,
      x: p.x,
      y: p.y,
      moved: drag.moved || Math.hypot(p.x - centre(drag.from).x, p.y - centre(drag.from).y) > 20,
    });
  };

  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    if (drawing && e.button === 2) {
      const p = toBoard(e.clientX, e.clientY);
      if (!squareAt(p.x, p.y)) {
        setDrawing(null); // let go outside the board: called off
        return;
      }
      const s: Shape =
        drawing.from === drawing.to
          ? { from: drawing.from, brush: drawing.brush }
          : { from: drawing.from, to: drawing.to, brush: drawing.brush };
      const same = (x: Shape) => x.from === s.from && x.to === s.to;
      const exists = shapes.find(same);
      const rest = shapes.filter((x) => !same(x));
      onShapes?.(exists && exists.brush === s.brush ? rest : [...rest, s]);
      setDrawing(null);
      return;
    }
    if (!drag) return;
    const p = toBoard(e.clientX, e.clientY);
    const sq = squareAt(p.x, p.y);
    if (drag.moved && sq && sq !== drag.from) {
      if (onSquare) {
        onSquare(sq);
        setDrag(null);
        return;
      }
      setSkipAnim(true);
      if (!tryMove(drag.from, sq)) {
        setSelected(null);
        setSkipAnim(false);
      }
    }
    setDrag(null);
  };

  const cells = [];
  const checkSq = chess?.inCheck()
    ? chess
        .board()
        .flat()
        .find((s) => s && s.type === 'k' && s.color === chess.turn())?.square
    : undefined;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = FILES[f] + (8 - r);
      const dx = flip ? 7 - f : f;
      const dy = flip ? 7 - r : r;
      const dark = (f + r) % 2 === 1;
      const hl = lastMove && (lastMove.from === sq || lastMove.to === sq);
      const sel = selected === sq;
      cells.push(
        <rect
          key={sq}
          x={dx * 100}
          y={dy * 100}
          width={100}
          height={100}
          fill={sel ? '#14551e88' : hl ? (dark ? SQ.hlDark : SQ.hlLight) : dark ? SQ.dark : SQ.light}
        />,
      );
      if (sel) cells.push(<rect key={`${sq}s`} x={dx * 100} y={dy * 100} width={100} height={100} fill="#14551e55" />);
    }
  }
  const markEls = marks.map((m) => {
    const c = centre(m.square);
    return (
      <rect key={`mk${m.square}`} x={c.x - 50} y={c.y - 50} width={100} height={100} fill={m.color} opacity={0.5} />
    );
  });
  const checkEl = checkSq
    ? (() => {
        const c = centre(checkSq);
        return (
          <g key="check">
            <defs>
              <radialGradient id="checkgrad">
                <stop offset="0%" stopColor="#ff0000" stopOpacity={1} />
                <stop offset="45%" stopColor="#e70000" stopOpacity={0.8} />
                <stop offset="100%" stopColor="#a90000" stopOpacity={0} />
              </radialGradient>
            </defs>
            <circle cx={c.x} cy={c.y} r={56} fill="url(#checkgrad)" />
          </g>
        );
      })()
    : null;

  const pieces = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = grid[r][f];
      if (!p) continue;
      const sq = FILES[f] + (8 - r);
      const dragging = Boolean(drag?.moved && drag.from === sq);
      const { x, y } = dragging ? { x: drag!.x, y: drag!.y } : centre(sq);
      const size = dragging ? 115 : 100;
      pieces.push({
        dragging,
        el: (
          <g
            key={track.ids.get(sq)?.id ?? sq}
            className={cn(
              'transition-transform duration-150 ease-out motion-reduce:transition-none',
              (dragging || drag || skipAnim) && 'transition-none',
            )}
            style={{ transform: `translate(${x}px, ${y}px)`, pointerEvents: 'none' }}
            opacity={dragging ? 0.9 : 1}
          >
            <image href={pieceUrl(p)} x={-size / 2} y={-size / 2} width={size} height={size} />
          </g>
        ),
      });
    }
  }
  // dragged piece on top
  pieces.sort((a, b) => Number(a.dragging) - Number(b.dragging));

  const dots = [...targets].map(([sq, capture]) => {
    const c = centre(sq);
    return capture ? (
      <circle
        key={`d${sq}`}
        cx={c.x}
        cy={c.y}
        r={44}
        fill="none"
        stroke="#14551e66"
        strokeWidth={10}
        pointerEvents="none"
      />
    ) : (
      <circle key={`d${sq}`} cx={c.x} cy={c.y} r={15} fill="#14551e66" pointerEvents="none" />
    );
  });

  const labels = [];
  if (coordinates) {
    for (let i = 0; i < 8; i++) {
      const file = FILES[flip ? 7 - i : i];
      const rank = flip ? i + 1 : 8 - i;
      const dark = i % 2 === 0; // bottom row of the board as drawn, the same for both orientations
      labels.push(
        <text
          key={`f${i}`}
          x={i * 100 + 95}
          y={792}
          fontSize={20}
          textAnchor="end"
          fontWeight={600}
          fill={dark ? SQ.light : SQ.dark}
          pointerEvents="none"
        >
          {file}
        </text>,
        <text
          key={`r${i}`}
          x={6}
          y={i * 100 + 24}
          fontSize={20}
          fontWeight={600}
          fill={(i + 1) % 2 === 1 ? SQ.dark : SQ.light}
          pointerEvents="none"
        >
          {rank}
        </text>,
      );
    }
  }

  const arrowEls = arrows.map((a, i) =>
    arrowEl(centre(a.from), centre(a.to), a.color ?? ARROW.best, a.width ?? 16, a.opacity ?? 0.8, `a${i}`),
  );
  const all =
    drawing && drawing.from !== drawing.to
      ? [...shapes, { from: drawing.from, to: drawing.to, brush: drawing.brush }]
      : shapes;
  const shapeEls = all.map((s, i) =>
    s.to
      ? arrowEl(centre(s.from), centre(s.to), BRUSH[s.brush], 15, 0.8, `s${i}`)
      : (() => {
          const c = centre(s.from);
          return (
            <circle
              key={`s${i}`}
              cx={c.x}
              cy={c.y}
              r={46}
              fill="none"
              stroke={BRUSH[s.brush]}
              strokeWidth={7}
              opacity={0.8}
              pointerEvents="none"
            />
          );
        })(),
  );

  let badgeEl = null;
  if (badge && badge.cls !== 'none') {
    const c = centre(badge.square);
    const s = CLS_STYLE[badge.cls];
    badgeEl = (
      <g transform={`translate(${Math.min(c.x + 30, 776)},${Math.max(c.y - 30, 24)})`} pointerEvents="none">
        <circle r={24} fill={s.color} stroke="#fff" strokeWidth={3} />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={badge.cls === 'blunder' || badge.cls === 'brilliant' ? 22 : 26}
          fontWeight={800}
          fill="#fff"
        >
          {s.glyph}
        </text>
      </g>
    );
  }

  let promoEl = null;
  if (promo && turn) {
    const c = centre(promo.to);
    const down = c.y < 400;
    const opts = ['q', 'n', 'r', 'b'];
    promoEl = (
      <g>
        <rect
          width={800}
          height={800}
          fill="#0006"
          onPointerDown={(e) => {
            e.stopPropagation();
            setPromo(null);
          }}
        />
        {opts.map((p, i) => {
          const y = c.y + (down ? i : -i) * 100;
          return (
            <g
              key={p}
              style={{ cursor: 'pointer' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onMove?.(promo.from + promo.to + p);
                setPromo(null);
                setSelected(null);
              }}
            >
              <circle cx={c.x} cy={y} r={48} fill="#f4f4f4" stroke="#888" />
              <image
                href={pieceUrl(turn === 'w' ? p.toUpperCase() : p)}
                x={c.x - 45}
                y={y - 45}
                width={90}
                height={90}
                pointerEvents="none"
              />
            </g>
          );
        })}
      </g>
    );
  }

  return (
    <svg
      ref={svgRef}
      viewBox="0 0 800 800"
      role="img"
      aria-label="Chess board"
      style={{
        width: '100%',
        display: 'block',
        borderRadius: 4,
        touchAction: 'pan-y pinch-zoom',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        cursor: onMove ? 'pointer' : undefined,
      }}
      onMouseDown={(e) => {
        // Stops a drag from starting a text selection (and Edge's selection mini menu).
        if (e.detail > 1) e.preventDefault();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        setDrag(null);
        setDrawing(null);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {cells}
      {markEls}
      {checkEl}
      {/* hidden for every board at once by the setting (review/uiPrefs.ts) */}
      <g className="in-data-[coords=off]:hidden">{labels}</g>
      {dots}
      <g key={orientation}>{pieces.map((p) => p.el)}</g>
      {arrowEls}
      {shapeEls}
      {badgeEl}
      {promoEl}
    </svg>
  );
}

/** Small static board for hover previews. */
export function MiniBoard({
  fen,
  orientation,
  lastMove,
}: {
  fen: string;
  orientation: 'white' | 'black';
  lastMove?: { from: string; to: string };
}) {
  return <Board fen={fen} orientation={orientation} lastMove={lastMove} coordinates={false} />;
}
