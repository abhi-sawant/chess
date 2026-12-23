import { DEFAULT_POSITION } from 'chess.js';
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { loadPrefs } from '../engine/prefs';
import { openingAt } from '../openings/detectOpening';
import {
  addedSince,
  analysisPgn,
  changedElsewhere,
  emptyAnalysis,
  hasMoves,
  hasWork,
  KEPT_KEY,
  loadAnalysis,
  loadKept,
  loadSetup,
  openPosition,
  saveAnalysis,
  saveKept,
  saveSetup,
  type SavedAnalysis,
} from '../review/analysis';
import { linkedFen } from '../review/analysisLink';
import { playHref, turnOf } from '../play/play';
import { pvToSan } from '../review/lines';
import { readPaste } from '../review/pgnImport';
import { checkSetup, setupFromFen, setupToFen, withPieces, type Setup } from '../review/setup';
import { addLine, addMove, ROOT } from '../review/tree';
import { useUiPrefs } from '../review/uiPrefs';
import { useTreeBoard } from '../review/useTreeBoard';
import { formatScore } from '../review/winProbability';
import BoardEditor from '../review/ui/BoardEditor';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import PgnPanel from '../review/ui/PgnPanel';
import PositionPanel from '../review/ui/PositionPanel';
import ShortMenu from '../review/ui/ShortMenu';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import TablebasePanel from '../review/ui/TablebasePanel';
import UndoBar from '../review/ui/UndoBar';
import TreeBoard, { TreeEvalBar, TreeMoves } from '../review/ui/TreeBoard';
import {
  TREE_BOARD_CARD,
  TREE_GRID,
  TREE_HEADER,
  TREE_HEADLINE,
  TREE_PANEL_CARD,
  TREE_TITLE,
} from '../review/ui/treeLayout';
import Icon from '../ui/Icon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/**
 * A free board: play moves for both sides, and every move is evaluated and judged like in a game review.
 * `?fen=` (`review/analysisLink.ts`) opens a position, seen from `side`, with the moves of `line`; what was on the board is kept aside.
 */
export default function Analysis() {
  const [prefs] = useState(loadPrefs);
  const [ui, setUi] = useUiPrefs();
  const [state, setState] = useState(loadAnalysis);
  const { tree, nodeId, shapes } = state;
  const node = tree.nodes[nodeId];
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  /** the position being set up; null while moves are played */
  const [setup, setSetup] = useState<Setup | null>(loadSetup);
  /** the positions before the last changes to it, newest last */
  const [before, setBefore] = useState<Setup[]>([]);
  const editSetup = (next: Setup) => {
    if (!setup) return;
    // a square tapped to no effect, or a FEN typed that is the same position, is nothing to undo
    if (setupToFen(next) !== setupToFen(setup)) setBefore((list) => [...list, setup]);
    setSetup(next);
  };
  const openSetup = (s: Setup | null) => {
    setBefore([]);
    setSetup(s);
  };
  useEffect(() => saveSetup(setup), [setup]);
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
  const [tab, setTab] = useState<'explorer' | 'pgn' | ''>('');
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

  // ----- a position from another page
  const [params, setParams] = useSearchParams();
  const link = params.get('fen');
  const [linkError, setLinkError] = useState('');
  /** the analyses links replaced, newest first: still there after the Undo has gone */
  const [kept, setKept] = useState(loadKept);
  const setAside = (list: SavedAnalysis[]) => setKept(saveKept(list));
  useEffect(() => {
    const other = (e: StorageEvent) => e.key === KEPT_KEY && setKept(loadKept());
    window.addEventListener('storage', other);
    return () => window.removeEventListener('storage', other);
  }, []);
  const openLink = useEffectEvent((param: string) => {
    // once only: a reload shows what was done here since
    setParams({}, { replace: true });
    const s = setupFromFen(linkedFen(param));
    const found = s && checkSetup(s);
    if (!found?.fen) {
      setLinkError(`This position can’t be opened. ${found?.error ?? 'The link has no valid FEN.'}`);
      return;
    }
    setLinkError('');
    b.setAutoplay(false);
    const aside: SavedAnalysis[] = [];
    // a position being set up is work too, once it is a possible one
    if (checked?.fen && checked.fen !== node.fen) aside.push(emptyAnalysis(checked.fen));
    openSetup(null);
    setOrientation(params.get('side') === 'black' ? 'black' : 'white');
    const next = openPosition(state, found.fen);
    if (!next.found) {
      keep('Position opened');
      if (hasMoves(state)) aside.push(state);
    }
    if (aside.length) setAside([...aside, ...kept]);
    // the moves played there, by a page that plays a position out
    const line = params.get('line')?.split('_');
    const added = line && addLine(next.state.tree, next.state.nodeId, line);
    setState(added ? { ...next.state, tree: added.tree } : next.state);
  });
  useEffect(() => {
    if (link !== null) openLink(link);
  }, [link]);
  const openKept = () => {
    const [first, ...rest] = kept;
    if (!first) return;
    b.setAutoplay(false);
    setUndo(null);
    // to the end, so that pressing it again goes through all of them
    setAside(hasMoves(state) ? [...rest, state] : rest);
    setState(first);
  };

  const openPaste = (text: string): string => {
    const { tree: read, shapes: drawn, tags, moves, cut } = readPaste(text);
    b.setAutoplay(false);
    keep('Analysis replaced');
    setState({ tree: read, nodeId: ROOT, shapes: drawn, tags });
    if (!moves) return 'Position opened.';
    return [
      `${moves} ${moves === 1 ? 'move' : 'moves'} opened.`,
      cut && `${cut} ${cut === 1 ? 'variation ends' : 'variations end'} early, at a move that isn’t possible.`,
    ]
      .filter(Boolean)
      .join(' ');
  };

  const startFen = tree.nodes[ROOT].fen;
  const custom = startFen !== DEFAULT_POSITION;
  const sans = useMemo(() => path.slice(1).map((id) => tree.nodes[id].san), [path, tree]);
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
    openSetup(setupFromFen(node.fen));
  };
  const finishSetup = () => {
    if (!checked?.fen) return;
    // nothing changed: keep the moves
    if (checked.fen !== node.fen) {
      keep('New position set up');
      setState(emptyAnalysis(checked.fen));
    }
    openSetup(null);
  };
  const reply = setup && boardFen && liveTop ? pvToSan(boardFen, liveTop.pv, 1)[0] : undefined;
  return (
    <>
      <div className={TREE_GRID}>
        <header className={TREE_HEADER}>
          <div className={TREE_HEADLINE}>
            <ShortMenu />
            <h1 className={TREE_TITLE}>Analysis board</h1>
          </div>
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
              {!b.ended && (
                <Button asChild variant="outline" title="Play this position out against the engine">
                  <Link to={playHref(node.fen, turnOf(node.fen))}>
                    <Icon name="swords" />
                    Play
                  </Link>
                </Button>
              )}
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
              onPieces={(pieces) => editSetup(withPieces(setup, pieces))}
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
          {b.engineNotice && (
            <p className="border-b border-border px-4 py-2.5 text-sm text-muted-foreground">{b.engineNotice}</p>
          )}
          {b.engineError && (
            <p className="border-b border-border px-4 py-2.5 text-sm text-destructive">{b.engineError}</p>
          )}
          {linkError && (
            <p role="alert" className="border-b border-border px-4 py-2.5 text-sm text-destructive">
              {linkError}
            </p>
          )}
          {kept.length > 0 && !setup && (
            <div className="flex items-center gap-2 border-b border-border px-4 py-1.5 text-sm text-muted-foreground">
              <span className="min-w-0 flex-1">
                {kept.length === 1 ? 'Your earlier analysis is kept.' : `${kept.length} earlier analyses are kept.`}
              </span>
              <Button variant="outline" size="sm" onClick={openKept}>
                {kept.length === 1 ? 'Open it' : 'Open latest'}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove the ${kept.length === 1 ? 'earlier' : 'latest'} analysis`}
                title={`Remove the ${kept.length === 1 ? 'earlier' : 'latest'} analysis`}
                onClick={() => setAside(kept.slice(1))}
              >
                <Icon name="x" />
              </Button>
            </div>
          )}
          {setup ? (
            <PositionPanel
              setup={setup}
              onSetup={editSetup}
              onUndo={
                before.length
                  ? () => {
                      setSetup(before[before.length - 1]);
                      setBefore((list) => list.slice(0, -1));
                    }
                  : undefined
              }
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
              onCancel={() => openSetup(null)}
            />
          ) : (
            <>
              {empty ? (
                <p className="m-auto px-6 py-10 text-center text-sm text-muted-foreground">
                  Play a move on the board, or{' '}
                  <Button variant="link" className="h-auto p-0" onClick={() => setTab('pgn')}>
                    paste a game or position
                  </Button>
                  . Each move shows up here with its evaluation.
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
              <Tabs value={tab} className="shrink-0 gap-0 border-t border-border p-3">
                <TabsList>
                  {(
                    [
                      ['explorer', 'Explorer'],
                      ['pgn', 'PGN / FEN'],
                    ] as const
                  ).map(([k, label]) => (
                    // a second click closes it again
                    <TabsTrigger
                      key={k}
                      value={k}
                      onClick={(e) => {
                        setTab(tab === k ? '' : k);
                        // after a click the arrow keys go back to stepping through the moves
                        if (e.detail > 0) e.currentTarget.blur();
                      }}
                    >
                      {label}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="pgn" className="mt-2 h-56 flex-none overflow-y-auto review-stacked:h-auto">
                  <PgnPanel fen={node.fen} buildPgn={() => analysisPgn(state)} onLoad={openPaste} />
                </TabsContent>
                <TabsContent value="explorer" className="mt-2 h-56 flex-none overflow-y-auto">
                  <TablebasePanel
                    fen={node.fen}
                    enabled={ui.tablebase}
                    onEnable={() => setUi({ tablebase: true })}
                    onMove={onBoardMove}
                  />
                  <ExplorerPanel
                    fen={node.fen}
                    sans={custom ? null : sans}
                    enabled={ui.explorer}
                    token={ui.lichessToken}
                    onEnable={() => setUi({ explorer: true })}
                    onMove={onBoardMove}
                  />
                </TabsContent>
              </Tabs>
            </>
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
            const rest = kept.filter((a) => a.tree !== undo.before.tree);
            if (rest.length < kept.length) setAside(rest);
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
