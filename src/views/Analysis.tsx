import { DEFAULT_POSITION } from 'chess.js';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { loadPrefs } from '../engine/prefs';
import { openingAt } from '../openings/detectOpening';
import { emptyAnalysis, judgeTree, loadAnalysis, saveAnalysis } from '../review/analysis';
import { engineArrows } from '../review/arrows';
import Board from '../review/Board';
import { keyIsTaken } from '../review/keys';
import { nullMoveFen, pvToSan } from '../review/lines';
import { checkSetup, setupFromFen, withPieces, type Setup } from '../review/setup';
import {
  addLine,
  addMove,
  lineEnd,
  pathTo,
  promote,
  removeNode,
  ROOT,
  setComment,
  STEP_KEYS,
  stepTo,
} from '../review/tree';
import { useUiPrefs } from '../review/uiPrefs';
import { useLiveEngine } from '../review/useLiveEngine';
import { usePositionEvals } from '../review/usePositionEvals';
import { formatScore, scoreOfPly, whiteWinOfPly, winPct } from '../review/winProbability';
import BoardControls from '../review/ui/BoardControls';
import BoardEditor from '../review/ui/BoardEditor';
import Captured from '../review/ui/Captured';
import EvalBar from '../review/ui/EvalBar';
import MoveList from '../review/ui/MoveList';
import PositionPanel from '../review/ui/PositionPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import { soundForSan, useSounds } from '../review/ui/useSounds';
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
  const [liveOn, setLiveOn] = useState(false);
  const [threat, setThreat] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [help, setHelp] = useState(false);
  /** the position being set up; null while moves are played */
  const [setup, setSetup] = useState<Setup | null>(null);
  const play = useSounds(ui.sounds);

  useEffect(() => saveAnalysis(state), [state]);

  const select = useCallback((id: string) => setState((s) => (s.tree.nodes[id] ? { ...s, nodeId: id } : s)), []);
  const flip = () => setOrientation((o) => (o === 'white' ? 'black' : 'white'));

  // move sounds when stepping forward one move
  const prevNode = useRef(nodeId);
  useEffect(() => {
    if (node.parent === prevNode.current && node.san) play(soundForSan(node.san));
    prevNode.current = node.id;
  }, [node, play]);

  const next = node.children[0] as string | undefined;
  if (autoplay && !next) setAutoplay(false);
  useEffect(() => {
    if (!autoplay || !next) return;
    const h = setTimeout(() => select(next), ui.autoplayMs);
    return () => clearTimeout(h);
  }, [autoplay, next, select, ui.autoplayMs]);

  const onBoardMove = (uci: string) =>
    setState((s) => {
      const r = addMove(s.tree, s.nodeId, uci);
      return r ? { ...s, tree: r.tree, nodeId: r.id } : s;
    });

  // ----- evaluations: the position on the board and the one before it first, then the line so far, then the rest
  const path = useMemo(() => pathTo(tree, nodeId), [tree, nodeId]);
  const fens = useMemo(
    () => [...[...path].reverse(), ...Object.keys(tree.nodes)].map((id) => tree.nodes[id].fen),
    [path, tree],
  );
  const { evals, error } = usePositionEvals(fens, prefs);
  const moves = useMemo(() => judgeTree(tree, evals, prefs.method), [tree, evals, prefs.method]);

  // The live engine keeps searching the position on the board: it feeds the eval bar and the best-move arrow. That
  // goes on while a position is set up, whenever what is on the board is a possible position.
  const checked = useMemo(() => setup && checkSetup(setup), [setup]);
  const boardFen = checked ? (checked.fen ?? null) : node.fen;
  const showThreat = liveOn && threat;
  const searchFen = showThreat && boardFen ? nullMoveFen(boardFen) : boardFen;
  const live = useLiveEngine(
    liveOn || ui.evalBar || ui.arrows || !!setup,
    searchFen,
    // a 2nd line tells an only move from a best move
    liveOn ? Math.max(2, ui.liveLines) : ui.arrows ? 2 : 1,
    prefs.engine,
  );
  const liveTop = !showThreat && boardFen && live.fen === boardFen ? live.lines[0] : undefined;
  const stored = boardFen ? evals.get(boardFen) : undefined;
  const score = liveTop ? { cp: liveTop.cp, mate: liveTop.mate } : stored && scoreOfPly(stored);
  const whiteWin = liveTop ? winPct(liveTop) : stored && whiteWinOfPly(stored);
  const arrows =
    (liveOn || ui.arrows) && searchFen && live.fen === searchFen
      ? engineArrows(searchFen, live.lines, { max: liveOn ? ui.liveLines : 1, threat: showThreat })
      : [];

  const judged = moves.get(node.id);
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
    setAutoplay(false);
    setSetup(setupFromFen(node.fen));
  };
  const finishSetup = () => {
    if (!checked?.fen) return;
    // nothing changed: keep the moves
    if (checked.fen !== node.fen) setState(emptyAnalysis(checked.fen));
    setSetup(null);
  };
  const reply = setup && boardFen && liveTop ? pvToSan(boardFen, liveTop.pv, 1)[0] : undefined;
  const engineError = error || (live.status === 'error' ? live.error : '');

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (keyIsTaken(e) || (setup && e.key.toLowerCase() !== 'f')) return;
    if (STEP_KEYS.has(e.key)) {
      e.preventDefault();
      const to = stepTo(tree, node.id, e.key);
      if (to) select(to);
      return;
    }
    switch (e.key.toLowerCase()) {
      case ' ': {
        e.preventDefault();
        const best = liveTop?.pv[0] ?? stored?.lines[0]?.pv[0];
        if (best) onBoardMove(best);
        break;
      }
      case 'l':
        setLiveOn((v) => !v);
        break;
      case 'x':
        setLiveOn(true);
        setThreat((v) => !v);
        break;
      case 'f':
        flip();
        break;
      case 'a':
        setAutoplay((v) => !v);
        break;
      case '?':
        setHelp((v) => !v);
        break;
      case 'escape':
        setHelp(false);
        break;
      default:
    }
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const sideBar = (c: 'w' | 'b') => (
    <div className="flex min-h-8 items-center gap-2 px-0.5 py-0.5">
      <i className="sq" style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }} />
      <strong>{c === 'w' ? 'White' : 'Black'}</strong>
      <Captured fen={node.fen} from={startFen} color={c} />
    </div>
  );

  const evalBar = ui.evalBar && <EvalBar whiteWin={whiteWin} score={score} orientation={orientation} />;

  return (
    <>
      {/* the same grid as the moves screen of the game review, see there for --chrome */}
      <div className="grid flex-1 gap-x-5 gap-y-3 [--chrome:176px] [--panel-min:320px] min-[961px]:[--chrome:108px] min-[1280px]:[--panel-min:370px] review-wide:grid-cols-[minmax(0,clamp(420px,calc(100dvh-var(--chrome)),940px))_minmax(var(--panel-min),1fr)] review-wide:grid-rows-[auto_minmax(0,1fr)]">
        <header className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 review-wide:col-start-2">
          <h1 className="min-w-0 flex-1 truncate text-lg leading-tight font-bold tracking-tight max-[960px]:sr-only">
            Analysis board
          </h1>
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
                onClick={() => setState(emptyAnalysis())}
                title="Clear the moves and go back to the starting position"
              >
                <Icon name="retry" />
                New
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="max-sm:hidden"
                onClick={() => setHelp(true)}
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

        <Card className="@container px-3 py-2 max-sm:px-2.5 max-sm:py-2 review-stacked:mx-auto review-stacked:w-full review-stacked:max-w-[max(340px,calc(100dvh-var(--chrome)))] review-wide:col-start-1 review-wide:row-span-2 review-wide:row-start-1 review-wide:self-start">
          {setup ? (
            <BoardEditor
              pieces={setup.pieces}
              onPieces={(pieces) => setSetup((s) => s && withPieces(s, pieces))}
              turn={setup.turn}
              orientation={orientation}
              arrows={arrows}
            >
              {evalBar}
            </BoardEditor>
          ) : (
            <>
              {sideBar(orientation === 'white' ? 'b' : 'w')}
              <div className="flex gap-2">
                {evalBar}
                <div className="min-w-0 flex-1">
                  <Board
                    fen={node.fen}
                    orientation={orientation}
                    lastMove={node.uci ? { from: node.uci.slice(0, 2), to: node.uci.slice(2, 4) } : undefined}
                    arrows={arrows}
                    badge={ui.badges && judged ? { square: judged.uci.slice(2, 4), cls: judged.cls } : undefined}
                    shapes={shapes[node.id] ?? []}
                    onShapes={(list) => setState((s) => ({ ...s, shapes: { ...s.shapes, [node.id]: list } }))}
                    onMove={onBoardMove}
                    onWheelStep={(d) => {
                      const to = d > 0 ? next : node.parent;
                      if (to) select(to);
                    }}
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
                autoplay={autoplay}
                onAutoplay={() => setAutoplay((v) => !v)}
                onFlip={flip}
                ui={ui}
                onUi={setUi}
                live={liveOn}
                onLive={setLiveOn}
                threat={showThreat}
                onThreat={(on) => {
                  if (on) setLiveOn(true);
                  setThreat(on);
                }}
                onClearShapes={
                  Object.values(shapes).some((s) => s.length)
                    ? () => setState((s) => ({ ...s, shapes: {} }))
                    : undefined
                }
              />
            </>
          )}
        </Card>

        <Card
          flush
          className="flex flex-col review-stacked:overflow-visible review-wide:col-start-2 review-wide:min-h-120 review-wide:overflow-y-auto review-wide:[contain:size]"
        >
          {engineError && <p className="border-b border-border px-4 py-2.5 text-sm text-destructive">{engineError}</p>}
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
            <MoveList
              tree={tree}
              current={node.id}
              review={null}
              analysis={moves}
              clocks={null}
              compact={ui.compactMoves}
              bestLines
              orientation={orientation}
              onSelect={select}
              onLine={(parentId, ucis, i) =>
                setState((s) => {
                  const r = addLine(s.tree, parentId, ucis);
                  return { ...s, tree: r.tree, nodeId: r.ids[i] ?? r.ids.at(-1) ?? parentId };
                })
              }
              onPromote={(id) =>
                setState((s) => {
                  // from anywhere in a variation, it is the move that starts it that changes places
                  let n = s.tree.nodes[id];
                  while (n.parent && s.tree.nodes[n.parent].children[0] === n.id) n = s.tree.nodes[n.parent];
                  return { ...s, tree: promote(s.tree, n.id) };
                })
              }
              onDelete={(id) =>
                setState((s) => ({
                  ...s,
                  tree: removeNode(s.tree, id),
                  nodeId: pathTo(s.tree, s.nodeId).includes(id) ? (s.tree.nodes[id].parent ?? ROOT) : s.nodeId,
                }))
              }
              onComment={(id) => {
                const text = window.prompt('Comment for this move', tree.nodes[id]?.comment ?? '');
                if (text !== null) setState((s) => ({ ...s, tree: setComment(s.tree, id, text.trim()) }));
              }}
            />
          )}
        </Card>
      </div>

      {help && <ShortcutHelp analysis onClose={() => setHelp(false)} />}
    </>
  );
}
