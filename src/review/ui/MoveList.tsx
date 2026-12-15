import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ClockData } from '../clocks';
import { formatSpent } from '../clocks';
import { CLS_STYLE } from '../clsStyle';
import { GLYPH } from '../pgnExport';
import { gameNodeId, type MoveTree, type TreeNode } from '../tree';
import { CLS_LABEL, type GameReview } from '../types';
import { formatScore } from '../winProbability';

interface Props {
  tree: MoveTree;
  current: string;
  review: GameReview | null;
  clocks: ClockData | null;
  compact: boolean;
  onSelect: (id: string) => void;
  onPromote: (id: string) => void;
  onDelete: (id: string) => void;
  onComment: (id: string) => void;
}

const num = (n: TreeNode) => Math.ceil(n.ply / 2);
const white = (n: TreeNode) => n.ply % 2 === 1;

export default function MoveList({
  tree,
  current,
  review,
  clocks,
  compact,
  onSelect,
  onPromote,
  onDelete,
  onComment,
}: Props) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const a = activeRef.current;
    const box = boxRef.current;
    if (!a || !box) return;
    const ar = a.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    if (ar.top < br.top || ar.bottom > br.bottom) box.scrollTop += ar.top - br.top - br.height / 2;
  }, [current]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const moveBtn = (n: TreeNode, label: string, main: boolean) => {
    const m = n.game && review ? review.moves[n.ply - 1] : undefined;
    const active = n.id === current;
    const glyph = m ? GLYPH[m.cls] : undefined;
    return (
      <button
        key={n.id}
        ref={active ? activeRef : undefined}
        className={`${main ? 'mv' : 'vmv'}${active ? ' active' : ''}`}
        title={m ? CLS_LABEL[m.cls] : undefined}
        onClick={() => onSelect(n.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ id: n.id, x: e.clientX, y: e.clientY });
        }}
      >
        {label && <span className="text-xs text-muted-foreground">{label}</span>}
        {main && m && (
          <span className="cls-dot sm" style={{ background: CLS_STYLE[m.cls].color }}>
            {CLS_STYLE[m.cls].glyph}
          </span>
        )}
        <span style={glyph ? { color: CLS_STYLE[m!.cls].color, fontWeight: 600 } : undefined}>
          {n.san}
          {glyph ?? ''}
        </span>
        {main && !compact && m && <span className="text-muted-foreground msc">{formatScore(m.scoreAfter)}</span>}
        {main && !compact && clocks?.spent[n.ply - 1] !== undefined && (
          <span className="text-muted-foreground mtime">{formatSpent(clocks.spent[n.ply - 1]!)}</span>
        )}
      </button>
    );
  };

  const comment = (n: TreeNode) => (n.comment ? <span className="mcomment">{n.comment}</span> : null);

  const label = (n: TreeNode, force: boolean) => (white(n) ? `${num(n)}.` : force ? `${num(n)}...` : '');
  const withComment = (n: TreeNode, force: boolean) => [
    moveBtn(n, label(n, force), false),
    n.comment ? <span key={`c${n.id}`}>{comment(n)}</span> : null,
  ];

  /** inline variation starting at `id`: main continuation, alternatives in parentheses right after the move they replace */
  const variation = (id: string): ReactNode[] => {
    let n = tree.nodes[id];
    const out: ReactNode[] = [...withComment(n, true)];
    let force = false;
    while (n.children.length) {
      const [mainId, ...alts] = n.children;
      const main = tree.nodes[mainId];
      out.push(...withComment(main, force));
      force = false;
      for (const alt of alts)
        out.push(
          <span key={`p${alt}`} className="vpar">
            ({variation(alt)})
          </span>,
        );
      if (alts.length) force = true;
      n = main;
    }
    return out;
  };

  // mainline rows with variation blocks inserted after the move they replace
  const blocks: ReactNode[] = [];
  let row: { no: number; w?: ReactNode; b?: ReactNode } | null = null;
  const flush = () => {
    if (!row) return;
    blocks.push(
      <div key={`r${row.no}-${blocks.length}`} className="mrow">
        <span className="text-xs text-muted-foreground mnum">{row.no}.</span>
        {row.w ?? <span className="text-xs text-muted-foreground mdots">…</span>}
        {row.b ?? <span />}
      </div>,
    );
    row = null;
  };
  for (let p = 1; tree.nodes[gameNodeId(p)]; p++) {
    const n = tree.nodes[gameNodeId(p)];
    const parent = tree.nodes[n.parent!];
    const alts = parent.children.filter((c) => c !== n.id);
    if (white(n)) {
      flush();
      row = { no: num(n), w: moveBtn(n, '', true) };
    } else {
      if (!row) row = { no: num(n) };
      row.b = moveBtn(n, '', true);
    }
    if (alts.length || n.comment) {
      flush();
      blocks.push(
        <div key={`v${n.id}`} className="vblock">
          {n.comment && <div>{comment(n)}</div>}
          {alts.map((a) => (
            <div key={a} className="vline">
              {variation(a)}
            </div>
          ))}
        </div>,
      );
    }
  }
  flush();
  // variations from the start position
  const rootAlts = tree.nodes.m0.children.slice(1);
  if (rootAlts.length) {
    blocks.unshift(
      <div key="vroot" className="vblock">
        {rootAlts.map((a) => (
          <div key={a} className="vline">
            {variation(a)}
          </div>
        ))}
      </div>,
    );
  }

  const menuNode = menu ? tree.nodes[menu.id] : undefined;
  return (
    <div ref={boxRef} className="movelist">
      {blocks}
      {menu && menuNode && (
        <div className="ctxmenu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            className="justify-start"
            onClick={() => {
              onComment(menu.id);
              setMenu(null);
            }}
          >
            {menuNode.comment ? 'Edit comment' : 'Add comment'}
          </Button>
          {!menuNode.game && (
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                onPromote(menu.id);
                setMenu(null);
              }}
            >
              Promote variation
            </Button>
          )}
          {!menuNode.game && (
            <Button
              variant="ghost"
              className="justify-start"
              onClick={() => {
                onDelete(menu.id);
                setMenu(null);
              }}
            >
              Delete from here
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
