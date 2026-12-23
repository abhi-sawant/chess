import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ClockData } from '../clocks';
import { formatSpent } from '../clocks';
import { CLS_STYLE } from '../clsStyle';
import { pvToSan, type LineMove } from '../lines';
import { GLYPH } from '../pgnExport';
import { gameNodeId, lineInTree, promoteTarget, ROOT, type MoveTree, type TreeNode } from '../tree';
import { CLS_LABEL, ERROR_CLS, type GameReview, type MoveReview } from '../types';
import { moveScoreText } from '../winProbability';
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
  /** something to say right under a game move, by its ply; keep the same object between renders */
  aside?: { ply: number; node: ReactNode };
  /** moves that get a warning sign, by node id, with its explanation */
  marks?: ReadonlyMap<string, string>;
  clocks: ClockData | null;
  compact: boolean;
  /** show the engine's better line under each inaccuracy, mistake, miss and blunder */
  bestLines: boolean;
  /** while mistakes are retried: the positions still to solve, whose variations would give the answer away */
  hidden?: ReadonlySet<string>;
  orientation: 'white' | 'black';
  onSelect: (id: string) => void;
  /** add `ucis` after `parentId` and go to the i-th one */
  onLine: (parentId: string, ucis: string[], i: number) => void;
  onPromote: (id: string) => void;
  onDelete: (id: string) => void;
  /** save a comment, '' to remove it; left out where comments can't be saved */
  onComment?: (id: string, text: string) => void;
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

interface Actions {
  select: (id: string) => void;
  line: Props['onLine'];
  menu: (id: string, x: number, y: number) => void;
}

/** What every row needs besides the moves it shows. The same object as long as nothing in it changed. */
interface Shared {
  tree: MoveTree;
  judged: (n: TreeNode) => MoveReview | undefined;
  analysis: boolean;
  marks?: ReadonlyMap<string, string>;
  clocks: ClockData | null;
  compact: boolean;
  orientation: 'white' | 'black';
  act: Actions;
}

/** The engine's better move under an error, and how much of it the tree already holds. */
interface Better {
  m: MoveReview;
  moves: LineMove[];
  parentId: string;
  /** tree nodes of its first moves */
  ids: string[];
  /** those nodes are drawn as this line, not as a variation of their own */
  whole: boolean;
}

/**
 * One line of the list. `ids` are the moves in it: only the blocks that hold the old or the new current move are drawn
 * again when stepping, which keeps a long game quick on a phone.
 */
type Block = { key: string; ids: ReadonlySet<string> } & (
  | { kind: 'row'; no: number; w?: TreeNode; b?: TreeNode; more: boolean }
  | { kind: 'note'; comment?: TreeNode; best?: Better; alts: string[]; aside?: ReactNode }
);

function MoveButton({
  s,
  n,
  label,
  main,
  active,
}: {
  s: Shared;
  n: TreeNode;
  label: string;
  main: boolean;
  active: boolean;
}) {
  const { compact, clocks, act } = s;
  const m = s.judged(n);
  const glyph = m ? GLYPH[m.cls] : undefined;
  const mark = s.marks?.get(n.id);
  const spent = clocks?.spent[n.ply - 1];
  return (
    <button
      data-active={active || undefined}
      aria-current={active || undefined}
      className={main ? MAIN : SIDE}
      title={m && (main ? CLS_LABEL[m.cls] : `${CLS_LABEL[m.cls]} (${moveScoreText(m)})`)}
      onClick={() => act.select(n.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        act.menu(n.id, e.clientX, e.clientY);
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
        {/* in the two columns the badge says it, and the row needs the room */}
        {!main && glyph}
      </span>
      {mark && (
        <span role="img" aria-label={mark} title={mark} className="inline-flex shrink-0 self-center text-warn">
          <Icon name="warn" size="sm" />
        </span>
      )}
      {!main && !compact && s.analysis && m && <span className={cn(DIM, 'ml-0.5')}>{moveScoreText(m)}</span>}
      {main && !compact && (m || spent !== undefined) && (
        <span className={cn(DIM, 'ml-auto flex gap-1.5')}>
          {m && <span>{moveScoreText(m)}</span>}
          {spent !== undefined && <span className="min-w-7 text-right max-xl:hidden">{formatSpent(spent)}</span>}
        </span>
      )}
    </button>
  );
}

const Comment = ({ n }: { n: TreeNode }) => (
  <span className="mx-1 text-xs whitespace-pre-line text-primary italic">{n.comment}</span>
);

const moveNo = (n: TreeNode, force: boolean) => (white(n) ? `${num(n)}.` : force ? `${num(n)}...` : '');

/** inline variation starting at `id`: main continuation, alternatives in parentheses right after the move they replace */
function variation(s: Shared, id: string, current: string | undefined): ReactNode[] {
  const withComment = (n: TreeNode, force: boolean) => [
    <MoveButton key={n.id} s={s} n={n} label={moveNo(n, force)} main={false} active={n.id === current} />,
    n.comment ? <Comment key={`c${n.id}`} n={n} /> : null,
  ];
  let n = s.tree.nodes[id];
  const out: ReactNode[] = [...withComment(n, true)];
  let force = false;
  while (n.children.length) {
    const [mainId, ...alts] = n.children;
    const main = s.tree.nodes[mainId];
    out.push(...withComment(main, force));
    force = false;
    for (const alt of alts)
      out.push(
        <span key={`p${alt}`} className="text-muted-foreground">
          ({variation(s, alt, current)})
        </span>,
      );
    if (alts.length) force = true;
    n = main;
  }
  return out;
}

function BetterLine({ s, best, current }: { s: Shared; best: Better; current: string | undefined }) {
  const { m, moves, parentId, ids, whole } = best;
  const ucis = moves.map((x) => x.uci);
  // Stepping along the engine line stores it as a variation: don't show it twice. Once the user branches off it or
  // comments on it, the variation below is the fuller version.
  const inVariation = !whole && ids.length === ucis.length;
  const at = whole && current ? ids.indexOf(current) : -1;
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <ClsDot cls={m.cls} small />
        <span>
          {CLS_LABEL[m.cls]}. <b className="font-semibold">{moves[0].san}</b> was best.
        </span>
      </div>
      {!inVariation && (
        <LineView
          moves={moves}
          orientation={s.orientation}
          active={at >= 0 ? at : undefined}
          onPick={(i) => s.act.line(parentId, ucis, i)}
          onMenu={(i, x, y) => {
            if (ids[i]) s.act.menu(ids[i], x, y);
          }}
        />
      )}
    </div>
  );
}

const DOTS = <span className="px-2 text-sm text-muted-foreground">…</span>;

const BlockView = memo(function BlockView({ s, block, current }: { s: Shared; block: Block; current?: string }) {
  if (block.kind === 'row') {
    const cell = (n: TreeNode) => <MoveButton s={s} n={n} label="" main active={n.id === current} />;
    return (
      <div className={ROW}>
        <span className={cn(DIM, 'pl-2')}>{block.no}</span>
        {block.w ? cell(block.w) : DOTS}
        {block.b ? cell(block.b) : block.more ? DOTS : <span />}
      </div>
    );
  }
  return (
    <div className={cn(NOTE, 'grid gap-1.5')}>
      {block.aside}
      {block.comment && (
        <div>
          <Comment n={block.comment} />
        </div>
      )}
      {block.best && <BetterLine s={s} best={block.best} current={current} />}
      {block.alts.length > 0 && (
        <div>
          {block.alts.map((a) => (
            <div key={a} className="[&+&]:mt-1 [&+&]:border-t [&+&]:border-border [&+&]:pt-1">
              {variation(s, a, current)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

/** The comment on one move, edited under the move list. */
function CommentEditor({
  label,
  text,
  onSave,
  onClose,
}: {
  label: string;
  text: string;
  onSave: (text: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(text);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const save = () => {
    onSave(value.trim());
    onClose();
  };
  return (
    <form
      className="grid shrink-0 gap-2 border-t border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save();
        else return;
        e.preventDefault();
      }}
    >
      <Textarea
        ref={box}
        className="font-sans"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`Comment on ${label}`}
        placeholder={`Comment on ${label}`}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </div>
    </form>
  );
}

/** `ids` and every move after them. */
function subtree(tree: MoveTree, ids: string[]): string[] {
  const out = [...ids];
  for (let i = 0; i < out.length; i++) out.push(...tree.nodes[out[i]].children);
  return out;
}

export default function MoveList({
  tree,
  current,
  review,
  analysis,
  aside,
  marks,
  clocks,
  compact,
  bestLines,
  hidden,
  orientation,
  onSelect,
  onLine,
  onPromote,
  onDelete,
  onComment,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  /** the move whose menu is open; stepping to another move closes it */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; at: string } | null>(null);
  /** the move whose comment is being written */
  const [commenting, setCommenting] = useState<string | null>(null);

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
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); // only the menu closes, not what is open behind it
      close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);

  /** the moves shown in the two columns */
  const line = useMemo(() => {
    const out: TreeNode[] = [];
    const after = (n: TreeNode): TreeNode | undefined => tree.nodes[analysis ? n.children[0] : gameNodeId(n.ply + 1)];
    for (let n = after(tree.nodes[ROOT]); n; n = after(n)) out.push(n);
    return out;
  }, [tree, analysis]);

  const judged = useCallback(
    (n: TreeNode): MoveReview | undefined =>
      analysis ? analysis.get(n.id) : n.game ? review?.moves[n.ply - 1] : undefined,
    [analysis, review],
  );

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

  // mainline rows; notes, the engine's better line and variations go right after the move they belong to
  const blocks = useMemo(() => {
    const out: Block[] = [];
    type Row = { no: number; w?: TreeNode; b?: TreeNode };
    let row = undefined as Row | undefined;
    const start = tree.nodes[ROOT];
    if (start.comment) out.push({ kind: 'note', key: 'vstart', ids: new Set([ROOT]), comment: start, alts: [] });
    const flush = () => {
      if (!row) return;
      const { no, w, b } = row;
      out.push({
        kind: 'row',
        key: `r${(w ?? b)!.id}`,
        ids: new Set([w?.id, b?.id].filter((x) => x !== undefined)),
        no,
        w,
        b,
        more: !!line[no * 2 - line[0].ply],
      });
      row = undefined;
    };
    for (const n of line) {
      const parentId = n.parent!;
      const secret = hidden?.has(parentId);
      let alts = secret ? [] : tree.nodes[parentId].children.filter((c) => c !== n.id);
      if (white(n)) {
        flush();
        row = { no: num(n), w: n };
      } else row = { no: num(n), w: row?.w, b: n };

      const found = bestLines && !secret ? better.get(n.ply) : undefined;
      let best: Better | undefined;
      if (found) {
        const stored = lineInTree(
          tree,
          parentId,
          found.moves.map((x) => x.uci),
        );
        if (stored.whole) alts = alts.filter((a) => a !== stored.ids[0]);
        best = { ...found, ...stored, parentId };
      }
      const extra = aside?.ply === n.ply ? aside.node : undefined;
      if (alts.length || n.comment || best || extra) {
        flush();
        const ids = new Set([...subtree(tree, alts), ...(best?.whole ? best.ids : [])]);
        out.push({ kind: 'note', key: `v${n.id}`, ids, comment: n.comment ? n : undefined, best, alts, aside: extra });
      }
    }
    flush();
    // variations from the start position after the last game move, or in a game without moves
    const after = (line.at(-1) ?? tree.nodes[ROOT]).children;
    if (after.length) out.push({ kind: 'note', key: 'vend', ids: new Set(subtree(tree, after)), alts: after });
    return out;
  }, [tree, line, better, bestLines, hidden, aside]);

  // the page passes new functions every time: the rows call the latest ones through this
  const latest = useRef({ onSelect, onLine, current });
  useLayoutEffect(() => {
    latest.current = { onSelect, onLine, current };
  });
  const select = useCallback((id: string) => latest.current.onSelect(id), []);
  const addLine = useCallback((id: string, ucis: string[], i: number) => latest.current.onLine(id, ucis, i), []);
  const openMenu = useCallback(
    (id: string, x: number, y: number) => setMenu({ id, x, y, at: latest.current.current }),
    [],
  );
  const shared = useMemo<Shared>(
    () => ({
      tree,
      judged,
      analysis: !!analysis,
      marks,
      clocks,
      compact,
      orientation,
      act: { select, line: addLine, menu: openMenu },
    }),
    [tree, judged, analysis, marks, clocks, compact, orientation, select, addLine, openMenu],
  );

  /** what can be done with a move, in the menu and in the bar under the list */
  const actions = (id: string) => {
    const n = tree.nodes[id];
    // the start position has no comment of the user's own, but a PGN can bring one
    if (!n || (id === ROOT && !n.comment)) return [];
    const up = promoteTarget(tree, id);
    return [
      onComment && { text: n.comment ? 'Edit comment' : 'Add comment', run: () => setCommenting(id) },
      up && { text: 'Promote', title: 'Promote this variation', run: () => onPromote(up) },
      !n.game && { text: 'Delete', title: 'Delete from here', run: () => onDelete(id) },
    ].filter((x) => !!x);
  };
  const at = tree.nodes[current];
  const noted = onComment && !hidden && commenting ? tree.nodes[commenting] : undefined;

  return (
    <div className="flex min-h-40 flex-1 flex-col">
      <div ref={boxRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 review-stacked:max-h-104">
        {blocks.map((b) => (
          <BlockView key={b.key} s={shared} block={b} current={b.ids.has(current) ? current : undefined} />
        ))}
      </div>
      {noted && (
        <CommentEditor
          key={noted.id}
          label={noted.id === ROOT ? 'the start position' : `${moveNo(noted, true)} ${noted.san}`}
          text={noted.comment ?? ''}
          onSave={(text) => onComment?.(noted.id, text)}
          onClose={() => setCommenting(null)}
        />
      )}
      {!noted && !hidden && line.length > 0 && (
        <div
          role="group"
          aria-label="Current move"
          className="flex min-h-10 shrink-0 items-center gap-1 border-t border-border px-2"
        >
          <span className="mr-auto truncate px-2 text-xs text-muted-foreground">
            {at && current !== ROOT ? `${moveNo(at, true)} ${at.san}` : 'Start position'}
          </span>
          {actions(current).map((x) => (
            <Button key={x.text} variant="ghost" size="sm" title={x.title} onClick={x.run}>
              {x.text}
            </Button>
          ))}
        </div>
      )}
      {menu && menu.at === current && tree.nodes[menu.id] && (
        <div
          className="fixed z-30 grid rounded-xl border border-border bg-card p-1 shadow-pop"
          style={{ left: Math.min(menu.x, window.innerWidth - 180), top: Math.min(menu.y, window.innerHeight - 130) }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {actions(menu.id).map((x) => (
            <Button
              key={x.text}
              variant="ghost"
              className="justify-start"
              onClick={() => {
                x.run();
                setMenu(null);
              }}
            >
              {x.title ?? x.text}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
