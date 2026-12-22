import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClockData } from '../clocks';
import { formatSpent } from '../clocks';
import { CLS_STYLE } from '../clsStyle';
import { pvToSan, type LineMove } from '../lines';
import { GLYPH } from '../pgnExport';
import { gameNodeId, lineInTree, ROOT, type MoveTree, type TreeNode } from '../tree';
import { CLS_LABEL, ERROR_CLS, type GameReview, type MoveReview } from '../types';
import { formatScore } from '../winProbability';
import Icon from '../../ui/Icon';
import LineView from './LineView';
import { ClsDot } from './MoveCard';

interface Props {
  tree: MoveTree;
  current: string;
  review: GameReview | null;
  /**
   * Given on the analysis board, where there is no game: the judged moves by node id. The main line is then simply the
   * first move everywhere, and any move can be promoted or deleted.
   */
  analysis?: ReadonlyMap<string, MoveReview>;
  /** moves that get a warning sign, by node id, with its explanation */
  marks?: ReadonlyMap<string, string>;
  clocks: ClockData | null;
  compact: boolean;
  /** show the engine's better line under each inaccuracy, mistake, miss and blunder */
  bestLines: boolean;
  orientation: 'white' | 'black';
  onSelect: (id: string) => void;
  /** add `ucis` after `parentId` and go to the i-th one */
  onLine: (parentId: string, ucis: string[], i: number) => void;
  onPromote: (id: string) => void;
  onDelete: (id: string) => void;
  onComment: (id: string) => void;
}

/** Five moves for each side, as on lichess. */
const BEST_LINE_PLIES = 10;

const num = (n: TreeNode) => Math.ceil(n.ply / 2);
const white = (n: TreeNode) => n.ply % 2 === 1;

const ROW = 'grid grid-cols-[2.25rem_minmax(0,1fr)_minmax(0,1fr)] items-center';
const MAIN =
  'flex h-8 min-w-0 cursor-pointer items-center justify-start gap-1.5 overflow-hidden rounded-md border-0 bg-transparent px-2 text-left text-sm whitespace-nowrap text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-active:bg-accent data-active:font-semibold';
const SIDE =
  'inline-flex cursor-pointer items-baseline gap-0.5 rounded-sm border border-transparent bg-transparent px-1 py-0 text-sm text-foreground hover:border-border data-active:border-primary data-active:bg-accent data-active:font-semibold';
const NOTE = 'my-0.5 ml-9 rounded-lg bg-muted px-3 py-2 text-sm leading-relaxed';
const DIM = 'text-xs font-normal text-muted-foreground tabular-nums';

export default function MoveList({
  tree,
  current,
  review,
  analysis,
  marks,
  clocks,
  compact,
  bestLines,
  orientation,
  onSelect,
  onLine,
  onPromote,
  onDelete,
  onComment,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  // keep the current move in view; opening or closing a panel above changes the height, hence the observer
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const reveal = () => {
      const a = box.querySelector('[data-active]');
      if (!a) return;
      const ar = a.getBoundingClientRect();
      const br = box.getBoundingClientRect();
      if (ar.top < br.top || ar.bottom > br.bottom) box.scrollTop += ar.top - br.top - br.height / 3;
    };
    reveal();
    const ro = new ResizeObserver(reveal);
    ro.observe(box);
    return () => ro.disconnect();
  }, [current]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  /** the moves shown in the two columns */
  const line = useMemo(() => {
    const out: TreeNode[] = [];
    const after = (n: TreeNode): TreeNode | undefined => tree.nodes[analysis ? n.children[0] : gameNodeId(n.ply + 1)];
    for (let n = after(tree.nodes[ROOT]); n; n = after(n)) out.push(n);
    return out;
  }, [tree, analysis]);

  const judged = (n: TreeNode): MoveReview | undefined =>
    analysis ? analysis.get(n.id) : n.game ? review?.moves[n.ply - 1] : undefined;

  /** by ply: what the engine would have played instead of each error */
  const better = useMemo(() => {
    const out = new Map<number, { m: MoveReview; moves: LineMove[] }>();
    const played = analysis ? line.flatMap((n) => analysis.get(n.id) ?? []) : (review?.moves ?? []);
    for (const m of played) {
      if (!ERROR_CLS.has(m.cls) || !m.bestUci || m.bestUci === m.uci) continue;
      const moves = pvToSan(m.fenBefore, m.bestPv, BEST_LINE_PLIES);
      if (moves.length) out.set(m.ply, { m, moves });
    }
    return out;
  }, [review, analysis, line]);

  const moveBtn = (n: TreeNode, label: string, main: boolean) => {
    const m = judged(n);
    const active = n.id === current;
    const glyph = m ? GLYPH[m.cls] : undefined;
    const mark = marks?.get(n.id);
    const spent = clocks?.spent[n.ply - 1];
    return (
      <button
        key={n.id}
        data-active={active || undefined}
        aria-current={active || undefined}
        className={main ? MAIN : SIDE}
        title={m && (main ? CLS_LABEL[m.cls] : `${CLS_LABEL[m.cls]} (${formatScore(m.scoreAfter)})`)}
        onClick={() => onSelect(n.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ id: n.id, x: e.clientX, y: e.clientY });
        }}
      >
        {label && <span className={DIM}>{label}</span>}
        {main && m && <ClsDot cls={m.cls} small />}
        <span
          className={cn(glyph && 'font-semibold')}
          // the class colours are made for badges; mixed with the text colour they stay readable as text
          style={glyph ? { color: `color-mix(in oklab, ${CLS_STYLE[m!.cls].color} 60%, var(--fg))` } : undefined}
        >
          {n.san}
          {glyph ?? ''}
        </span>
        {mark && (
          <span role="img" aria-label={mark} title={mark} className="inline-flex shrink-0 self-center text-warn">
            <Icon name="warn" size="sm" />
          </span>
        )}
        {!main && !compact && analysis && m && <span className={cn(DIM, 'ml-0.5')}>{formatScore(m.scoreAfter)}</span>}
        {main && !compact && (m || spent !== undefined) && (
          <span className={cn(DIM, 'ml-auto flex gap-2', !analysis && 'max-[420px]:hidden')}>
            {m && <span>{formatScore(m.scoreAfter)}</span>}
            {spent !== undefined && <span className="min-w-8 text-right max-xl:hidden">{formatSpent(spent)}</span>}
          </span>
        )}
      </button>
    );
  };

  const comment = (n: TreeNode) => <span className="mx-1 text-xs text-primary italic">{n.comment}</span>;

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
          <span key={`p${alt}`} className="text-muted-foreground">
            ({variation(alt)})
          </span>,
        );
      if (alts.length) force = true;
      n = main;
    }
    return out;
  };

  const variations = (ids: string[]) =>
    ids.map((a) => (
      <div key={a} className="[&+&]:mt-1 [&+&]:border-t [&+&]:border-border [&+&]:pt-1">
        {variation(a)}
      </div>
    ));

  // mainline rows; notes, the engine's better line and variations go right after the move they belong to
  const blocks: ReactNode[] = [];
  let row: { no: number; w?: ReactNode; b?: ReactNode } | null = null;
  const dots = <span className="px-2 text-sm text-muted-foreground">…</span>;
  const flush = () => {
    if (!row) return;
    blocks.push(
      <div key={`r${row.no}-${blocks.length}`} className={ROW}>
        <span className={cn(DIM, 'pl-2')}>{row.no}</span>
        {row.w ?? dots}
        {row.b ?? (line[row.no * 2 - line[0].ply] ? dots : <span />)}
      </div>,
    );
    row = null;
  };
  for (const n of line) {
    const parentId = n.parent!;
    let alts = tree.nodes[parentId].children.filter((c) => c !== n.id);
    if (white(n)) {
      flush();
      row = { no: num(n), w: moveBtn(n, '', true) };
    } else {
      if (!row) row = { no: num(n) };
      row.b = moveBtn(n, '', true);
    }

    const best = bestLines ? better.get(n.ply) : undefined;
    let bestNote: ReactNode = null;
    if (best) {
      const ucis = best.moves.map((x) => x.uci);
      const stored = lineInTree(tree, parentId, ucis);
      // Stepping along the engine line stores it as a variation: don't show it twice. Once the user branches off it or
      // comments on it, the variation below is the fuller version.
      const inVariation = !stored.whole && stored.ids.length === ucis.length;
      if (stored.whole) alts = alts.filter((a) => a !== stored.ids[0]);
      const at = stored.whole ? stored.ids.indexOf(current) : -1;
      bestNote = (
        <div>
          <div className="flex items-center gap-1.5">
            <ClsDot cls={best.m.cls} small />
            <span>
              {CLS_LABEL[best.m.cls]}. <b className="font-semibold">{best.moves[0].san}</b> was best.
            </span>
          </div>
          {!inVariation && (
            <LineView
              moves={best.moves}
              orientation={orientation}
              active={at >= 0 ? at : undefined}
              onPick={(i) => onLine(parentId, ucis, i)}
              onMenu={(i, x, y) => {
                if (stored.ids[i]) setMenu({ id: stored.ids[i], x, y });
              }}
            />
          )}
        </div>
      );
    }
    if (alts.length || n.comment || bestNote) {
      flush();
      blocks.push(
        <div key={`v${n.id}`} className={cn(NOTE, 'grid gap-1.5')}>
          {n.comment && <div>{comment(n)}</div>}
          {bestNote}
          {alts.length > 0 && <div>{variations(alts)}</div>}
        </div>,
      );
    }
  }
  flush();
  // variations from the start position after the last game move, or in a game without moves
  const after = (line.at(-1) ?? tree.nodes[ROOT]).children;
  if (after.length) {
    blocks.push(
      <div key="vend" className={NOTE}>
        {variations(after)}
      </div>,
    );
  }

  const menuNode = menu ? tree.nodes[menu.id] : undefined;
  const item = (text: string, act: (id: string) => void) => (
    <Button
      variant="ghost"
      className="justify-start"
      onClick={() => {
        if (menu) act(menu.id);
        setMenu(null);
      }}
    >
      {text}
    </Button>
  );
  return (
    <div ref={boxRef} className="min-h-40 flex-1 overflow-y-auto overscroll-contain p-2 review-stacked:max-h-104">
      {blocks}
      {menu && menuNode && (
        <div
          className="fixed z-30 grid rounded-xl border border-border bg-card p-1 shadow-pop"
          style={{ left: Math.min(menu.x, window.innerWidth - 180), top: Math.min(menu.y, window.innerHeight - 130) }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {item(menuNode.comment ? 'Edit comment' : 'Add comment', onComment)}
          {!menuNode.game && !line.includes(menuNode) && item('Promote variation', onPromote)}
          {!menuNode.game && item('Delete from here', onDelete)}
        </div>
      )}
    </div>
  );
}
