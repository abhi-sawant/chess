import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import type { ReviewPrefs } from '../engine/prefs';
import { judgeTree } from './analysis';
import { engineArrows } from './arrows';
import { keyIsTaken } from './keys';
import { nullMoveFen } from './lines';
import { endedWhiteWin } from './moves';
import { switchLive, switchThreat } from './liveSwitch';
import { pathTo, STEP_KEYS, stepTo, type MoveTree } from './tree';
import type { UiPrefs } from './uiPrefs';
import { useLiveEngine } from './useLiveEngine';
import { usePositionEvals } from './usePositionEvals';
import { scoreOfPly, whiteWinOfPly, winPct } from './winProbability';
import { soundForSan, useSounds } from './ui/useSounds';

/**
 * A free move tree on a board, as on the analysis board and the opening trainer: every position of the tree is
 * evaluated once (and each move judged like in a game review), a live engine searches the position on the board for
 * the eval bar and arrows, and the keyboard steps through the tree. Render it with `ui/TreeBoard`.
 */
export function useTreeBoard(opts: {
  tree: MoveTree;
  nodeId: string;
  select: (id: string) => void;
  onMove: (uci: string) => void;
  onFlip: () => void;
  prefs: ReviewPrefs;
  ui: UiPrefs;
  /** what the live engine searches instead of the current node, e.g. a position being set up (null: nothing) */
  boardFen?: string | null;
  /** keep the live engine on whatever the toggles say (the position editor shows its best move) */
  engineOn?: boolean;
  /** only the flip key works, e.g. while a position is set up */
  onlyFlip?: boolean;
}) {
  const { tree, nodeId, select, onMove, onFlip, prefs, ui } = opts;
  const node = tree.nodes[nodeId];
  const [liveSwitch, setLiveSwitch] = useState({ on: false, threat: false });
  const liveOn = liveSwitch.on;
  const [autoplay, setAutoplay] = useState(false);
  const [help, setHelp] = useState(false);
  const play = useSounds(ui.sounds);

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

  // ----- evaluations: the position on the board and the one before it first, then the line so far, then the rest
  const path = useMemo(() => pathTo(tree, nodeId), [tree, nodeId]);
  const fens = useMemo(
    () => [...[...path].reverse(), ...Object.keys(tree.nodes)].map((id) => tree.nodes[id].fen),
    [path, tree],
  );
  const { evals, error } = usePositionEvals(fens, prefs);
  const moves = useMemo(() => judgeTree(tree, evals, prefs.method), [tree, evals, prefs.method]);

  // The live engine keeps searching the position on the board: it feeds the eval bar and the best-move arrow.
  const boardFen = opts.boardFen === undefined ? node.fen : opts.boardFen;
  const showThreat = liveOn && liveSwitch.threat;
  const searchFen = showThreat && boardFen ? nullMoveFen(boardFen) : boardFen;
  const live = useLiveEngine(
    liveOn || ui.evalBar || ui.arrows || !!opts.engineOn,
    searchFen,
    // a 2nd line tells an only move from a best move
    liveOn ? Math.max(2, ui.liveLines) : ui.arrows ? 2 : 1,
    prefs.engine,
    !liveOn,
  );
  const liveTop = !showThreat && boardFen && live.fen === boardFen ? live.lines[0] : undefined;
  const stored = boardFen ? evals.get(boardFen) : undefined;
  const score = liveTop ? { cp: liveTop.cp, mate: liveTop.mate } : stored && scoreOfPly(stored);
  /** the game is over on the board: known without an engine */
  const over = useMemo(() => (boardFen ? endedWhiteWin(boardFen) : undefined), [boardFen]);
  const whiteWin = over ?? (liveTop ? winPct(liveTop) : stored && whiteWinOfPly(stored));
  const arrows =
    (liveOn || ui.arrows) && searchFen && live.fen === searchFen
      ? engineArrows(searchFen, live.lines, { max: liveOn ? ui.liveLines : 1, threat: showThreat })
      : [];
  const engineError = error || (live.status === 'error' ? live.error : '');

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (keyIsTaken(e) || (opts.onlyFlip && e.key.toLowerCase() !== 'f')) return;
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
        if (best) onMove(best);
        break;
      }
      case 'l':
        setLiveSwitch((s) => switchLive(s));
        break;
      case 'x':
        setLiveSwitch((s) => switchThreat(s));
        break;
      case 'f':
        onFlip();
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

  return {
    tree,
    node,
    next,
    path,
    select,
    onMove,
    onFlip,
    /** judged moves by node id */
    moves,
    judged: moves.get(node.id),
    liveOn,
    setLiveOn: (on: boolean) => setLiveSwitch((s) => switchLive(s, on)),
    showThreat,
    setThreat: (on: boolean) => setLiveSwitch((s) => switchThreat(s, on)),
    autoplay,
    setAutoplay,
    help,
    setHelp,
    liveTop,
    stored,
    score,
    whiteWin,
    ended: over !== undefined,
    arrows,
    engineError,
    engineNotice: live.notice,
  };
}

export type TreeBoardState = ReturnType<typeof useTreeBoard>;
