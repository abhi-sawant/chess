import type { Shape } from '../../db/schema';
import Board from '../Board';
import { addLine, lineEnd, pathTo, promote, removeNode, ROOT, setComment, type MoveTree } from '../tree';
import type { UiPrefs } from '../uiPrefs';
import type { TreeBoardState } from '../useTreeBoard';
import { useWide } from '../useWide';
import BoardControls from './BoardControls';
import Captured from './Captured';
import EvalBar from './EvalBar';
import MoveList from './MoveList';
import TypedMove from './TypedMove';

export function TreeEvalBar({
  b,
  ui,
  orientation,
}: {
  b: TreeBoardState;
  ui: UiPrefs;
  orientation: 'white' | 'black';
}) {
  return ui.evalBar ? <EvalBar whiteWin={b.whiteWin} score={b.score} orientation={orientation} /> : null;
}

/** The board card's content: player bars, eval bar, board and the controls under it. */
export default function TreeBoard({
  b,
  orientation,
  ui,
  onUi,
  shapes,
  onShapes,
  onClearShapes,
}: {
  b: TreeBoardState;
  orientation: 'white' | 'black';
  ui: UiPrefs;
  onUi: (patch: Partial<UiPrefs>) => void;
  shapes: Shape[];
  onShapes: (list: Shape[]) => void;
  onClearShapes?: () => void;
}) {
  const { node, next, tree, judged, select } = b;
  const startFen = tree.nodes[ROOT].fen;
  const wide = useWide();
  const sideBar = (c: 'w' | 'b') => (
    <div className="flex min-h-8 items-center gap-2 px-0.5 py-0.5">
      <i className="sq" style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }} />
      <strong>{c === 'w' ? 'White' : 'Black'}</strong>
      <Captured fen={node.fen} from={startFen} color={c} />
    </div>
  );
  return (
    <>
      {sideBar(orientation === 'white' ? 'b' : 'w')}
      <div className="flex gap-2">
        <TreeEvalBar b={b} ui={ui} orientation={orientation} />
        <div className="min-w-0 flex-1">
          <Board
            fen={node.fen}
            orientation={orientation}
            lastMove={node.uci ? { from: node.uci.slice(0, 2), to: node.uci.slice(2, 4) } : undefined}
            arrows={b.arrows}
            badge={ui.badges && judged ? { square: judged.uci.slice(2, 4), cls: judged.cls } : undefined}
            shapes={shapes}
            onShapes={onShapes}
            onMove={b.onMove}
            onWheelStep={
              wide
                ? (d) => {
                    const to = d > 0 ? next : node.parent;
                    if (to) select(to);
                  }
                : undefined
            }
          />
          <TypedMove
            fen={node.fen}
            lastMove={node.uci ? { from: node.uci.slice(0, 2), to: node.uci.slice(2, 4) } : undefined}
            san={node.san}
            onMove={b.onMove}
          />
        </div>
      </div>
      {sideBar(orientation === 'white' ? 'w' : 'b')}
      <BoardControls
        locked={false}
        atStart={!node.parent}
        atEnd={!next}
        onFirst={() => select(ROOT)}
        onPrev={() => node.parent && select(node.parent)}
        onNext={() => next && select(next)}
        onLast={() => select(lineEnd(tree, node.id))}
        autoplay={b.autoplay}
        onAutoplay={() => b.setAutoplay((v) => !v)}
        onFlip={b.onFlip}
        ui={ui}
        onUi={onUi}
        live={b.liveOn}
        onLive={b.setLiveOn}
        threat={b.showThreat}
        onThreat={(on) => {
          if (on) b.setLiveOn(true);
          b.setThreat(on);
        }}
        onClearShapes={onClearShapes}
      />
    </>
  );
}

interface TreeAt {
  tree: MoveTree;
  nodeId: string;
}

/** The move list of a free tree: variations can be added, promoted, deleted and commented. */
export function TreeMoves<S extends TreeAt>({
  b,
  ui,
  orientation,
  update,
  onBeforeDelete,
  marks,
  comments = true,
}: {
  b: TreeBoardState;
  ui: UiPrefs;
  orientation: 'white' | 'black';
  /** change the page's tree state */
  update: (fn: (s: S) => S) => void;
  /** called just before moves are deleted, e.g. to keep them for an undo */
  onBeforeDelete?: () => void;
  marks?: ReadonlyMap<string, string>;
  /** offer comments; off where they would not be saved */
  comments?: boolean;
}) {
  return (
    <MoveList
      tree={b.tree}
      current={b.node.id}
      review={null}
      analysis={b.moves}
      marks={marks}
      clocks={null}
      compact={ui.compactMoves}
      bestLines
      orientation={orientation}
      onSelect={b.select}
      onLine={(parentId, ucis, i) =>
        update((s) => {
          const r = addLine(s.tree, parentId, ucis);
          return { ...s, tree: r.tree, nodeId: r.ids[i] ?? r.ids.at(-1) ?? parentId };
        })
      }
      onPromote={(id) => update((s) => ({ ...s, tree: promote(s.tree, id) }))}
      onDelete={(id) => {
        onBeforeDelete?.();
        update((s) => ({
          ...s,
          tree: removeNode(s.tree, id),
          nodeId: pathTo(s.tree, s.nodeId).includes(id) ? (s.tree.nodes[id].parent ?? ROOT) : s.nodeId,
        }));
      }}
      onComment={
        comments
          ? (id) => {
              const text = window.prompt('Comment for this move', b.tree.nodes[id]?.comment ?? '');
              if (text !== null) update((s) => ({ ...s, tree: setComment(s.tree, id, text.trim()) }));
            }
          : undefined
      }
    />
  );
}
