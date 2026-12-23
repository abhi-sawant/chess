import { DEFAULT_POSITION } from 'chess.js';
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { loadPrefs } from '../engine/prefs';
import { openingAt } from '../openings/detectOpening';
import {
  addedSince,
  changedElsewhere,
  emptyAnalysis,
  hasWork,
  loadAnalysis,
  saveAnalysis,
  type SavedAnalysis,
} from '../review/analysis';
import { pvToSan } from '../review/lines';
import { checkSetup, setupFromFen, withPieces, type Setup } from '../review/setup';
import { addMove, ROOT } from '../review/tree';
import { useUiPrefs } from '../review/uiPrefs';
import { useTreeBoard } from '../review/useTreeBoard';
import { formatScore } from '../review/winProbability';
import BoardEditor from '../review/ui/BoardEditor';
import PositionPanel from '../review/ui/PositionPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import UndoBar from '../review/ui/UndoBar';
import TreeBoard, { TreeEvalBar, TreeMoves } from '../review/ui/TreeBoard';
import { TREE_BOARD_CARD, TREE_GRID, TREE_HEADER, TREE_PANEL_CARD, TREE_TITLE } from '../review/ui/treeLayout';
import Icon from '../ui/Icon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** A free board: play moves for both sides, and every move is evaluated and judged like in a game review. */
export default function Analysis() {
  const [prefs] = useState(loadPrefs);
  const [ui, setUi] = useUiPrefs();
  const [state, setState] = useState(loadAnalysis);
  const { tree, nodeId, shapes } = state;
  const node = tree.nodes[nodeId];
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  /** the position being set up; null while moves are played */
  const [setup, setSetup] = useState<Setup | null>(null);
  /** the analysis as it was before New, Play from here or a delete, offered back for a few seconds */
  const [undo, setUndo] = useState<{ id: number; label: string; before: SavedAnalysis } | null>(null);
  const keep = (label: string) => setUndo((u) => (hasWork(state) ? { id: (u?.id ?? 0) + 1, label, before: state } : u));

  useEffect(() => saveAnalysis(state), [state]);

  // The board can be open in two tabs: take over what the other one saved, so neither writes over newer work. A tab
  // in the back/forward cache gets no storage event, hence the check when it is shown again.
  const takeOver = useEffectEvent(() => {
    const other = changedElsewhere(state.nodeId);
    if (!other) return;
    setUndo((u) =>
      addedSince(other, state) ? { id: (u?.id ?? 0) + 1, label: 'Changed in another tab', before: state } : null,
    );
    setState(other);
  });
  useEffect(() => {
    const check = () => takeOver();
    window.addEventListener('storage', check);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  const select = useCallback((id: string) => setState((s) => (s.tree.nodes[id] ? { ...s, nodeId: id } : s)), []);
  const flip = () => setOrientation((o) => (o === 'white' ? 'black' : 'white'));

  const onBoardMove = (uci: string) =>
    setState((s) => {
      const r = addMove(s.tree, s.nodeId, uci);
      return r ? { ...s, tree: r.tree, nodeId: r.id } : s;
    });

  // The live engine also runs while a position is set up, whenever what is on the board is a possible position.
  const checked = useMemo(() => setup && checkSetup(setup), [setup]);
  const boardFen = checked ? (checked.fen ?? null) : node.fen;
  const b = useTreeBoard({
    tree,
    nodeId,
    select,
    onMove: onBoardMove,
    onFlip: flip,
    prefs,
    ui,
    boardFen,
    engineOn: !!setup,
    onlyFlip: !!setup,
  });
  const { path, liveTop, stored, score } = b;

  const startFen = tree.nodes[ROOT].fen;
  const custom = startFen !== DEFAULT_POSITION;
  const empty = !tree.nodes[ROOT].children.length;
  const subtitle = useMemo(() => {
    for (const id of [...path].reverse()) {
      const o = openingAt(tree.nodes[id].fen);
      if (o) return `${o.eco} ${o.name}`;
    }
    return custom ? 'Your own position' : path.length > 1 ? 'Unclassified' : 'Starting position';
  }, [path, tree, custom]);

  const startSetup = () => {
    b.setAutoplay(false);
    setSetup(setupFromFen(node.fen));
  };
  const finishSetup = () => {
    if (!checked?.fen) return;
    // nothing changed: keep the moves
    if (checked.fen !== node.fen) {
      keep('New position set up');
      setState(emptyAnalysis(checked.fen));
    }
    setSetup(null);
  };
  const reply = setup && boardFen && liveTop ? pvToSan(boardFen, liveTop.pv, 1)[0] : undefined;
  return (
    <>
      <div className={TREE_GRID}>
        <header className={TREE_HEADER}>
          <h1 className={TREE_TITLE}>Analysis board</h1>
          {!setup && (
            <>
              <Button
                variant="outline"
                onClick={startSetup}
                title="Set up a position: put the pieces where you want them"
              >
                <Icon name="sliders" />
                Set up
              </Button>
              <Button
                variant="outline"
                disabled={empty && !custom}
                onClick={() => {
                  keep('Analysis cleared');
                  setState(emptyAnalysis());
                }}
                title="Clear the moves and go back to the starting position"
              >
                <Icon name="retry" />
                New
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="max-sm:hidden"
                onClick={() => b.setHelp(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
              >
                <Icon name="keyboard" />
              </Button>
            </>
          )}
          <p className="w-full truncate text-xs text-muted-foreground" title={setup ? undefined : subtitle}>
            {setup ? 'Set up a position' : subtitle}
          </p>
        </header>

        <Card className={TREE_BOARD_CARD}>
          {setup ? (
            <BoardEditor
              pieces={setup.pieces}
              onPieces={(pieces) => setSetup((s) => s && withPieces(s, pieces))}
              turn={setup.turn}
              orientation={orientation}
              arrows={b.arrows}
            >
              <TreeEvalBar b={b} ui={ui} orientation={orientation} />
            </BoardEditor>
          ) : (
            <TreeBoard
              b={b}
              orientation={orientation}
              ui={ui}
              onUi={setUi}
              shapes={shapes[node.id] ?? []}
              onShapes={(list) => setState((s) => ({ ...s, shapes: { ...s.shapes, [node.id]: list } }))}
              onClearShapes={
                Object.values(shapes).some((s) => s.length) ? () => setState((s) => ({ ...s, shapes: {} })) : undefined
              }
            />
          )}
        </Card>

        <Card flush className={TREE_PANEL_CARD}>
          {b.engineError && (
            <p className="border-b border-border px-4 py-2.5 text-sm text-destructive">{b.engineError}</p>
          )}
          {setup ? (
            <PositionPanel
              setup={setup}
              onSetup={setSetup}
              error={checked?.error}
              result={
                reply && score ? (
                  <>
                    Best move <strong>{reply.san}</strong>{' '}
                    <span className="text-muted-foreground tabular-nums">
                      {formatScore(score)} · depth {liveTop?.depth}
                    </span>
                  </>
                ) : stored?.terminalWhiteWin !== undefined ? (
                  'The game is over in this position.'
                ) : undefined
              }
              onFlip={flip}
              onDone={finishSetup}
              onCancel={() => setSetup(null)}
            />
          ) : empty ? (
            <p className="m-auto px-6 py-10 text-center text-sm text-muted-foreground">
              Play a move on the board. Each move shows up here with its evaluation.
            </p>
          ) : (
            <TreeMoves<SavedAnalysis>
              b={b}
              ui={ui}
              orientation={orientation}
              update={setState}
              onBeforeDelete={() => keep('Moves deleted')}
            />
          )}
        </Card>
      </div>

      {undo && !setup && (
        <UndoBar
          key={undo.id}
          label={undo.label}
          onUndo={() => {
            b.setAutoplay(false);
            setState(undo.before);
            // moves made since then would be lost: offer them back the same way
            setUndo(
              addedSince(undo.before, state)
                ? { id: undo.id + 1, label: 'Earlier analysis restored', before: state }
                : null,
            );
          }}
          onDone={() => setUndo(null)}
        />
      )}
      {b.help && <ShortcutHelp analysis onClose={() => b.setHelp(false)} />}
    </>
  );
}
