import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import EvalGraph from '../charts/EvalGraph';
import MoveTimeChart from '../charts/MoveTimeChart';
import { backToGames } from '../gamesFilter';
import { nextToReview, reviewHref, stepsAround } from '../gamesTrail';
import { db } from '../db/schema';
import { ENGINES, type EngineId } from '../engine/engines';
import { loadPrefs, savePrefs, type ReviewPrefs } from '../engine/prefs';
import { bestMoveColor, engineArrows, MARK } from '../review/arrows';
import Board, { type BoardArrow } from '../review/Board';
import { buildReview } from '../review/buildReview';
import { clockLine, formatClock, parseClocks } from '../review/clocks';
import { gameInfo, gameTitle } from '../review/gameInfo';
import { keyIsTaken } from '../review/keys';
import { nullMoveFen } from '../review/lines';
import { annotatorOf, exportPgn } from '../review/pgnExport';
import { pgnNotes } from '../review/pgnImport';
import { analysisHref } from '../review/analysisLink';
import { playGameHref, playHref, turnOf } from '../play/play';
import MethodPicker from '../review/MethodPicker';
import type { ReviewMethod } from '../review/methods';
import { endedByRule, endedWhiteWin } from '../review/moves';
import { judgeAttempt, judgeByWin, nextResult, retryList } from '../review/retry';
import {
  addLine,
  addMove,
  fromMoves,
  gameNodeId,
  lineEnd,
  mainlinePly,
  pathTo,
  promote,
  removeNode,
  ROOT,
  setComment,
  STEP_KEYS,
  stepTo,
  type MoveTree,
} from '../review/tree';
import { bulkProgress, bulkReview, useBulkReview } from '../review/bulkReview';
import { REVIEW_VERSION, type Cls, type MoveReview } from '../review/types';
import { useUiPrefs } from '../review/uiPrefs';
import { useBookExit } from '../review/useBookExit';
import { useLiveEngine } from '../review/useLiveEngine';
import { useNotes } from '../review/useNotes';
import { useWide } from '../review/useWide';
import { moverPct, winPct } from '../review/winProbability';
import BoardControls from '../review/ui/BoardControls';
import BookNote from '../review/ui/BookNote';
import Captured from '../review/ui/Captured';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import ExportMenu from '../review/ui/ExportMenu';
import ListSteps from '../review/ui/ListSteps';
import MoveCard from '../review/ui/MoveCard';
import EvalBar from '../review/ui/EvalBar';
import { LessonNote, StarButton } from '../review/ui/GameMark';
import MoveList from '../review/ui/MoveList';
import RetryPanel, { RetryBar, RetryDone, type RetryState } from '../review/ui/RetryPanel';
import SetupPanel from '../review/ui/SetupPanel';
import ShortMenu from '../review/ui/ShortMenu';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import Icon from '../ui/Icon';
import RemoveGamesDialog from '../ui/RemoveGamesDialog';
import { usePageTitle } from '../ui/pageTitle';
import SummaryPanel from '../review/ui/SummaryPanel';
import TablebasePanel from '../review/ui/TablebasePanel';
import { SHORT_CONTROLS, TREE_BOARD, TREE_BOARD_CARD, TREE_GRID, TREE_PANEL_CARD } from '../review/ui/treeLayout';
import TypedMove from '../review/ui/TypedMove';
import UndoBar from '../review/ui/UndoBar';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const KEY_MOMENTS = new Set<Cls>(['brilliant', 'great', 'miss', 'mistake', 'blunder']);
type Tab = 'eval' | 'time' | 'explorer' | 'share';

/** The node on the board, and the game move the key-moments card describes: it stays while a variation from it is explored. */
interface Pos {
  id: string;
  card: number;
}

function goTo(p: Pos, id: string, keepCard = false): Pos {
  const ply = /^m(\d+)$/.exec(id); // a game move, see tree.ts
  return { id, card: ply && !keepCard ? Number(ply[1]) : p.card };
}

/** The stored engine lines of the position before a reviewed move. */
const storedLines = (m: MoveReview) => m.alternatives.map((a) => ({ ...a.score, pv: a.pv }));

/** One page per game: going from one review to another starts clean, so nothing of the first game reaches the second. */
export default function Review() {
  const { id = '' } = useParams();
  return <GameReviewPage key={id} id={id} />;
}

function GameReviewPage({ id }: { id: string }) {
  const [search, setSearch] = useSearchParams();
  const startPly = Math.max(0, Math.trunc(Number(search.get('ply'))) || 0);
  // Two screens on one page: the game's numbers first, then the moves. The screen is in the URL, so Back returns to the
  // numbers; a link to a position (?ply=N) goes straight to the moves.
  const atMoves = search.get('view') === 'moves' || startPly > 0;
  const openMoves = useCallback(() => {
    if (atMoves) return;
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      next.set('view', 'moves');
      return next;
    });
  }, [atMoves, setSearch]);
  const game = useLiveQuery(async () => (await db.games.get(id)) ?? null, [id]);
  const stored = useLiveQuery(async () => (await db.reviews.get(id)) ?? null, [id]);
  usePageTitle(game ? gameTitle(game) : undefined);
  const steps = useLiveQuery(() => stepsAround(id), [id]);
  const nextId = useLiveQuery(() => nextToReview(id), [id]);
  const left = useBookExit(game);
  const bookAside = useMemo(
    () =>
      game && left
        ? { ply: left.path.length + (left.san ? 1 : 0), node: <BookNote exit={left} game={game} /> }
        : undefined,
    [game, left],
  );

  const [prefs, setPrefs] = useState<ReviewPrefs>(loadPrefs);
  /** The method tab the review is shown with: every method scores the same analysis. Opens at the Settings default. */
  const [method, setMethod] = useState<ReviewMethod>(() => loadPrefs().method);
  const [ui, setUi] = useUiPrefs();
  /** the game is being handed to the review runner */
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showSetup, setShowSetup] = useState(false);

  // ?ply=N opens the game at the position after move N (e.g. from a puzzle)
  const [{ id: nodeId, card: cardPly }, setPos] = useState<Pos>({ id: gameNodeId(startPly), card: startPly });
  const setNodeId = useCallback((nid: string, keepCard = false) => setPos((p) => goTo(p, nid, keepCard)), []);
  const [flipped, setFlipped] = useState(false);
  const [tab, setTab] = useState<Tab>('eval');
  const [keyOpen, setKeyOpen] = useState(false);
  const [liveOn, setLiveOn] = useState(false);
  const [threat, setThreat] = useState(false);
  const [retry, setRetry] = useState<RetryState | null>(null);
  /** the round that just ended, whose result is shown */
  const [retryDone, setRetryDone] = useState<Pick<RetryState, 'list' | 'results'> | null>(null);
  /** what a deleted variation took away; offered back only while nothing else changed the tree */
  const [undo, setUndo] = useState<{ id: number; before: MoveTree; after: MoveTree; nodeId: string } | null>(null);
  const [autoplay, setAutoplay] = useState(false);
  const [help, setHelp] = useState(false);
  /** this game, while its delete dialog is open */
  const [removing, setRemoving] = useState<string[] | null>(null);
  const navigate = useNavigate();
  const [queue, setQueue] = useState<string[]>([]);
  /** Stop a line that is playing. An empty queue stays the same array, so stepping doesn't render the page twice. */
  const stopLine = useCallback(() => setQueue((q) => (q.length ? [] : q)), []);
  const bulk = useBulkReview();
  const wide = useWide();

  // merged into what is saved now, so the default method chosen in Settings is never overwritten from here
  const updatePrefs = useCallback((patch: Partial<ReviewPrefs>) => {
    const p = { ...loadPrefs(), ...patch };
    setPrefs(p);
    savePrefs(p);
  }, []);
  const setEngine = useCallback((engine: EngineId) => updatePrefs({ engine }), [updatePrefs]);
  const play = useSounds(ui.sounds);

  // the review of this game started here is over: its result (or that it was stopped) is on this page
  const over = bulk.single === id && bulk.status === 'idle' && !bulk.error && !bulk.failed.length;
  // it is done, but the saved review has not reached the page yet: not the moment to say "not reviewed"
  const arriving = over && bulk.done > 0 && !stored;
  useEffect(() => {
    if (!over) return;
    // a result that doesn't come was deleted since: then the game is "not reviewed" after all
    const h = setTimeout(() => bulkReview().dismiss(), arriving ? 2000 : 0);
    return () => clearTimeout(h);
  }, [over, arriving]);

  const baseTree = useMemo(() => (game ? fromMoves(game.moves) : null), [game]);
  const pgnTree = useMemo(() => (game && baseTree ? pgnNotes(game.pgn, baseTree) : null), [game, baseTree]);
  const review = useMemo(() => {
    if (!game || !stored || stored.version < 1 || stored.plies.length !== game.moves.length + 1) return null;
    return buildReview(game, stored.plies, method);
  }, [game, stored, method]);
  const outdated = Boolean(review && stored && stored.version < REVIEW_VERSION);
  const clocks = useMemo(() => (game ? parseClocks(game.pgn, game.timeControl, game.moves.length) : null), [game]);

  const { tree, shapes, setTree, setShapes } = useNotes(id, baseTree, pgnTree, (next, prev) => {
    // newer notes from another device: stay on the same position, or go back to the game where the variation is gone
    if (next.nodes[nodeId]?.fen === prev.nodes[nodeId]?.fen) return;
    stopLine();
    setNodeId(gameNodeId(mainlinePly(prev, nodeId)));
  });
  const t = tree ?? baseTree;
  const node = t?.nodes[nodeId] ?? t?.nodes[ROOT];
  const mainPly = t && node ? mainlinePly(t, node.id) : 0;
  const total = game ? game.moves.length : 0;

  // The address follows the board, so reloading or copying it comes back to the same move. Written straight to the
  // history entry: the router would draw the page again for it, and every step would become a Back stop.
  useEffect(() => {
    if (!atMoves) return;
    const path = window.location.pathname;
    const h = setTimeout(() => {
      const now = new URLSearchParams(window.location.search);
      // the page may be on its way out already
      if (window.location.pathname !== path || !(now.has('view') || now.has('ply'))) return;
      now.set('view', 'moves');
      if (mainPly) now.set('ply', String(mainPly));
      else now.delete('ply');
      const next = `?${now}`;
      if (next !== window.location.search) window.history.replaceState(window.history.state, '', path + next);
    }, 200);
    return () => clearTimeout(h);
  }, [atMoves, mainPly]);

  // back at the numbers: whatever was running over the moves ends
  useEffect(() => {
    if (atMoves) return;
    setRetry(null);
    setRetryDone(null);
    setKeyOpen(false);
    setAutoplay(false);
    stopLine();
  }, [atMoves, stopLine]);

  // move sounds when stepping forward one move
  const prevNode = useRef<string>(ROOT);
  useEffect(() => {
    if (!t || !node) return;
    if (node.parent === prevNode.current && node.san) play(soundForSan(node.san));
    prevNode.current = node.id;
  }, [node, t, play]);

  const select = useCallback(
    (nid: string) => {
      stopLine();
      setNodeId(nid);
      openMoves();
    },
    [openMoves, setNodeId, stopLine],
  );
  const go = useCallback((p: number) => select(gameNodeId(Math.max(0, Math.min(total, p)))), [select, total]);

  const addLineAt = useCallback(
    (parentId: string, ucis: string[], i = ucis.length - 1) => {
      if (!t) return;
      const r = addLine(t, parentId, ucis);
      setTree(r.tree);
      select(r.ids[i] ?? r.ids.at(-1) ?? parentId);
    },
    [t, setTree, select],
  );

  const playThrough = useCallback(
    (parentId: string, ucis: string[]) => {
      if (!t) return;
      const r = addLine(t, parentId, ucis);
      setTree(r.tree);
      setNodeId(parentId, true);
      setQueue(r.ids);
    },
    [t, setTree, setNodeId],
  );

  // step through a queued line, then autoplay
  useEffect(() => {
    if (!queue.length) return;
    const h = setTimeout(() => {
      setNodeId(queue[0], queue.length > 1);
      setQueue((q) => q.slice(1));
    }, 750);
    return () => clearTimeout(h);
  }, [queue, setNodeId]);

  useEffect(() => {
    if (!autoplay || !t || !node) return;
    const n = t.nodes[node.id].children[0];
    if (!n) {
      setAutoplay(false);
      return;
    }
    const h = setTimeout(() => setNodeId(n), ui.autoplayMs);
    return () => clearTimeout(h);
  }, [autoplay, node, t, ui.autoplayMs, setNodeId]);

  // ----- live engine
  // Positions with no stored review eval (user variations, or an unreviewed game) still feed the
  // eval bar, lichess-style: the engine runs quietly (1 line) even when the live engine is off.
  const hasStoredEval = !!(node?.game && review);
  /** White's win% where the game is over on the board: mate, stalemate, or a draw by rule at the end of the game */
  const drawnByRule = useMemo(() => !!game && endedByRule(game.moves, game.result), [game]);
  const nodeFen = node?.fen;
  const endedHere = useMemo(() => (nodeFen ? endedWhiteWin(nodeFen) : undefined), [nodeFen]);
  const ended = endedHere ?? (node?.game && node.ply === total && total > 0 && drawnByRule ? 50 : undefined);
  // It also draws the best-move arrow in variations, which takes a 2nd line to tell an only move from a best move.
  const variationArrows = ui.arrows && !!node && !node.game;
  const quietEngine = !liveOn && !hasStoredEval && (ui.evalBar || variationArrows);
  const searchFen = node ? (threat && liveOn ? nullMoveFen(node.fen) : node.fen) : null;
  const live = useLiveEngine(
    (liveOn || quietEngine) && !retry,
    searchFen,
    liveOn ? Math.max(2, ui.liveLines) : variationArrows ? 2 : 1,
    prefs.engine,
    !liveOn,
  );

  // ----- retry ("learn from your mistakes")
  const retryColor: 'w' | 'b' | undefined =
    game?.myColor === 'black' ? 'b' : game?.myColor === 'white' ? 'w' : undefined;
  const retryCandidates = useMemo(() => {
    if (!review) return [];
    return retryColor
      ? retryList(review, retryColor)
      : [...retryList(review, 'w'), ...retryList(review, 'b')].sort((a, b) => a.ply - b.ply);
  }, [review, retryColor]);
  const startRetry = useCallback(
    (ply?: number, only?: MoveReview[]) => {
      if (!review) return;
      const list = only
        ? only
        : ply && !retryCandidates.some((m) => m.ply === ply)
          ? [review.moves[ply - 1]]
          : retryCandidates;
      const idx = ply
        ? Math.max(
            0,
            list.findIndex((m) => m.ply === ply),
          )
        : 0;
      setRetry({ list, idx, status: 'try', results: {} });
      setRetryDone(null);
      setKeyOpen(false);
      setAutoplay(false);
      stopLine();
      setNotice('');
      openMoves();
      if (list[idx]) setNodeId(gameNodeId(list[idx].ply - 1));
    },
    [review, retryCandidates, openMoves, setNodeId, stopLine],
  );
  const retryMove = retry?.list[retry.idx];
  /** the positions still to solve: a variation tried or played there earlier would show the answer in the move list */
  const unsolved = useMemo(
    () =>
      retry &&
      new Set(
        retry.list
          .filter((_, i) => (i === retry.idx ? retry.status !== 'right' && retry.status !== 'solution' : i > retry.idx))
          .map((m) => gameNodeId(m.ply - 1)),
      ),
    [retry],
  );

  const probe = live.probe;
  const attemptRetry = useCallback(
    async (uci: string) => {
      if (!retry || !retryMove) return;
      let san: string;
      let after: string;
      try {
        const c = new Chess(retryMove.fenBefore);
        const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        san = mv.san;
        after = c.fen();
        uci = mv.from + mv.to + (mv.promotion ?? '');
      } catch {
        return;
      }
      const m = retryMove;
      const finish = (v: 'best' | 'good' | 'bad') => {
        const ok = v !== 'bad';
        play(ok ? 'correct' : 'wrong');
        setRetry((r) =>
          r && r.list[r.idx] === m
            ? {
                ...r,
                status: ok ? 'right' : 'wrong',
                feedback:
                  v === 'best'
                    ? 'Best move!'
                    : v === 'good'
                      ? `Good move. ${m.bestSan ?? 'The engine move'} was slightly better.`
                      : uci === m.uci
                        ? `That is the move ${m.color === retryColor ? 'you' : m.color === 'w' ? 'White' : 'Black'} played in the game.`
                        : "That's not it. Try again.",
                results: { ...r.results, [m.ply]: nextResult(r.results[m.ply], ok ? 'right' : 'wrong') },
              }
            : r,
        );
      };
      setRetry({ ...retry, status: 'checking', attempt: { uci, san } });
      const end = endedWhiteWin(after); // the engine has no line for a finished game
      const verdict = end === undefined ? judgeAttempt(m, uci) : judgeByWin(m.winBefore, moverPct(end, m.color));
      if (verdict !== 'unknown') {
        finish(verdict);
        return;
      }
      try {
        const line = await probe(after, 14);
        if (line) {
          finish(judgeByWin(m.winBefore, moverPct(winPct(line), m.color)));
          return;
        }
      } catch {
        /* said below: a move is never called wrong because the engine failed */
      }
      setRetry((r) => (r && r.list[r.idx] === m ? { ...r, status: 'unknown' } : r));
    },
    [retry, retryMove, retryColor, probe, play],
  );

  const retryNav = (d: 1 | -1) => {
    if (!retry || !retryMove) return;
    const idx = retry.idx + d;
    if (idx < 0) return;
    const { list } = retry;
    // going back to look again passes over nothing
    const results =
      d > 0 ? { ...retry.results, [retryMove.ply]: nextResult(retry.results[retryMove.ply], 'passed') } : retry.results;
    if (idx >= list.length) {
      setRetry(null);
      setRetryDone({ list, results });
      return;
    }
    setNodeId(gameNodeId(list[idx].ply - 1));
    setRetry({ ...retry, idx, status: 'try', attempt: undefined, feedback: undefined, results });
  };

  /** the board takes an answer to the mistake being retried */
  const canTry = retry?.status === 'try' || retry?.status === 'wrong' || retry?.status === 'unknown';

  // ----- board interaction
  const onBoardMove = useCallback(
    (uci: string) => {
      if (retry) {
        if (canTry) void attemptRetry(uci);
        return;
      }
      if (!t || !node) return;
      const r = addMove(t, node.id, uci);
      if (!r) return;
      setTree(r.tree);
      select(r.id);
    },
    [retry, canTry, attemptRetry, t, node, setTree, select],
  );

  const bestUciHere = (): string | undefined => {
    if (!node) return undefined;
    if ((liveOn ? !threat : variationArrows) && live.fen === node.fen && live.lines[0]?.pv[0])
      return live.lines[0].pv[0];
    if (node.game && review && node.ply < review.moves.length) return review.moves[node.ply].bestUci;
    return undefined;
  };

  // ----- keyboard
  const allKeys = review ? review.moves.filter((m) => KEY_MOMENTS.has(m.cls)) : [];
  const keyPlies = allKeys.filter((m) => !ui.myMoments || !retryColor || m.color === retryColor).map((m) => m.ply);
  const prevKey = [...keyPlies].reverse().find((p) => p < mainPly);
  const nextKey = keyPlies.find((p) => p > mainPly);
  const goKey = (ply: number) => {
    setRetry(null);
    setRetryDone(null);
    setKeyOpen(true);
    go(ply);
  };
  const toggleKey = () => {
    if (keyOpen && !retry) setKeyOpen(false);
    else goKey(keyPlies.includes(mainPly) ? mainPly : (nextKey ?? keyPlies[0] ?? mainPly));
  };
  const toggleRetry = () => {
    if (retry) setRetry(null);
    else startRetry();
  };

  // threats show only while the live engine is on, and switching it off ends them
  const onLive = (on: boolean) => {
    setLiveOn(on);
    if (!on) setThreat(false);
  };
  const onThreat = (on: boolean) => {
    if (on) setLiveOn(true);
    setThreat(on);
  };

  /** set until the next frame: a held key takes one step per frame, however fast it repeats */
  const stepFrame = useRef(0);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!t || !node || keyIsTaken(e)) return;
    const k = e.key;
    const handled = () => e.preventDefault();
    if (k === 'Escape') {
      if (help) setHelp(false);
      else if (retry) setRetry(null);
      else if (retryDone) setRetryDone(null);
      else setKeyOpen(false);
      return;
    }
    // one mistake at a time: no stepping away, and no best move played for you
    if (retry && (STEP_KEYS.has(k) || k === ' ' || k === 'a' || k === 'A')) {
      handled();
      return;
    }
    if (STEP_KEYS.has(k)) {
      handled();
      if (e.repeat && stepFrame.current) return;
      stepFrame.current ||= requestAnimationFrame(() => {
        stepFrame.current = 0;
      });
      if (!stepTo(t, node.id, k)) return;
      stopLine();
      // from where the last press led, even if that isn't on the screen yet
      setPos((p) => goTo(p, stepTo(t, p.id, k) ?? p.id));
      openMoves();
      return;
    }
    switch (k) {
      case ' ': {
        handled();
        const b = bestUciHere();
        if (b) onBoardMove(b);
        break;
      }
      case 'l':
      case 'L':
        onLive(!liveOn);
        break;
      case 'x':
      case 'X':
        onThreat(!(liveOn && threat));
        break;
      case 'f':
      case 'F':
        setFlipped((v) => !v);
        break;
      case 'a':
      case 'A':
        openMoves();
        setAutoplay((v) => !v);
        break;
      case 'r':
      case 'R':
        if (review) toggleRetry();
        break;
      case 'n':
      case 'N':
        if (nextKey !== undefined) goKey(nextKey);
        break;
      case 'p':
      case 'P':
        if (prevKey !== undefined) goKey(prevKey);
        break;
      case '?':
        setHelp((v) => !v);
        break;
      default:
    }
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  /** The review runs outside the page (`bulkReview.ts`), so it goes on when the user leaves. While another review runs,
   *  this game is put at the front of its queue: two pools of engines at once would be slower and could run out of memory. */
  async function start() {
    setError('');
    setNotice('');
    setStarting(true);
    try {
      const { engine, depth, mode } = prefs;
      const r = await bulkReview().enqueue([id], { engine, depth, mode, rerun: true, front: true });
      if (r.queued) setShowSetup(false);
      else {
        setError(
          r.elsewhere
            ? 'A review is running in another tab. Analyse this game there, or wait until it is done.'
            : 'The last review is still stopping. Try again in a moment.',
        );
      }
    } catch (e) {
      setError((e as Error).message || 'Review failed');
    } finally {
      setStarting(false);
    }
  }

  if (game === undefined || stored === undefined || (game && !t)) {
    return (
      <div className="grid gap-4" role="status">
        <span className="sr-only">Loading…</span>
        <Skeleton className="h-10 w-full max-w-md" />
        <Skeleton className="h-[min(70dvh,560px)] w-full" />
      </div>
    );
  }
  if (game === null || !t || !node) {
    return (
      <Card className="px-4 py-14 text-center">
        <p className="text-sm text-muted-foreground">
          Game not found. <Link to="/games">Back to games</Link>
        </p>
      </Card>
    );
  }

  const baseOrientation = game.myColor ?? 'white';
  const orientation: 'white' | 'black' = flipped ? (baseOrientation === 'white' ? 'black' : 'white') : baseOrientation;
  const cur: MoveReview | undefined = node.game && node.ply > 0 && review ? review.moves[node.ply - 1] : undefined;
  const names = { w: game.white, b: game.black };
  const askSetup = !review || showSetup;
  // this game is waiting in, or being analysed by, the review that is running
  const bulkPos = bulk.queue.indexOf(game.id);
  const bulkActive = bulk.active[game.id];
  const inBulk = bulkPos >= 0 || !!bulkActive;
  /** the run is for this game alone, started from this page */
  const alone = bulk.single === game.id && bulk.status !== 'idle';
  const joins = bulk.status === 'running';
  const failure =
    error || (bulk.failed.find((f) => f.id === game.id)?.error ?? (bulk.single === game.id && bulk.error)) || '';

  // ----- what the board shows
  let boardFen = node.fen;
  let lastMove = node.uci ? { from: node.uci.slice(0, 2), to: node.uci.slice(2, 4) } : undefined;
  const arrows: BoardArrow[] = [];
  let badge: { square: string; cls: Cls } | undefined;
  let marks: { square: string; color: string }[] = [];
  if (retry && retryMove) {
    const prevUci = retryMove.ply > 1 ? review?.moves[retryMove.ply - 2]?.uci : undefined;
    boardFen = retryMove.fenBefore;
    lastMove = prevUci ? { from: prevUci.slice(0, 2), to: prevUci.slice(2, 4) } : undefined;
    if (retry.attempt && retry.status !== 'try' && retry.status !== 'solution') {
      const back = retry.status === 'wrong' || retry.status === 'unknown'; // the move was taken back
      try {
        const c = new Chess(retryMove.fenBefore);
        c.move({
          from: retry.attempt.uci.slice(0, 2),
          to: retry.attempt.uci.slice(2, 4),
          promotion: retry.attempt.uci[4],
        });
        if (!back) boardFen = c.fen();
        const col = retry.status === 'right' ? MARK.right : retry.status === 'wrong' ? MARK.wrong : '#888';
        marks = [
          { square: retry.attempt.uci.slice(0, 2), color: col },
          { square: retry.attempt.uci.slice(2, 4), color: col },
        ];
        if (!back) lastMove = { from: retry.attempt.uci.slice(0, 2), to: retry.attempt.uci.slice(2, 4) };
      } catch {
        /* ignore */
      }
    }
    if (retry.status === 'solution' && retryMove.bestUci) {
      arrows.push({
        from: retryMove.bestUci.slice(0, 2),
        to: retryMove.bestUci.slice(2, 4),
        color: bestMoveColor(retryMove.fenBefore, storedLines(retryMove)),
      });
    }
  } else {
    if (ui.arrows && cur?.bestUci && cur.bestUci !== cur.uci) {
      // the move that was missed; fainter when the live engine also shows what to play now
      arrows.push({
        from: cur.bestUci.slice(0, 2),
        to: cur.bestUci.slice(2, 4),
        color: bestMoveColor(cur.fenBefore, storedLines(cur)),
        opacity: liveOn ? 0.35 : 0.75,
      });
    }
    if ((liveOn || variationArrows) && searchFen && live.fen === searchFen) {
      arrows.push(...engineArrows(searchFen, live.lines, { max: liveOn ? ui.liveLines : 1, threat: liveOn && threat }));
    }
    if (ui.badges && cur) badge = { square: cur.uci.slice(2, 4), cls: cur.cls };
  }

  // ----- evaluation
  const liveTop = (liveOn || quietEngine) && !(liveOn && threat) && live.fen === node.fen ? live.lines[0] : undefined;
  const over100 = !retry && ended !== undefined;
  const scoreNow =
    retry || over100
      ? undefined
      : liveTop
        ? { cp: liveTop.cp, mate: liveTop.mate }
        : node.game && review
          ? review.scores[node.ply]
          : undefined;
  const whiteWin = retry
    ? 50
    : over100
      ? ended
      : liveTop
        ? winPct(liveTop)
        : node.game && review
          ? review.whiteWin[node.ply]
          : undefined;

  // ----- player bars
  const clockAt = (c: 'w' | 'b') => {
    if (!clocks) return undefined;
    for (let p = mainPly; p >= 1; p--)
      if ((p % 2 === 1) === (c === 'w') && clocks.clocks[p - 1] !== undefined) return clocks.clocks[p - 1];
    return clocks.base;
  };
  const playerBar = (c: 'w' | 'b') => {
    const clk = clockAt(c);
    const toMove = boardFen.split(' ')[1] === c;
    return (
      <div className="flex min-h-8 items-center justify-between gap-2 px-0.5 py-0.5 review-short:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <i className="sq shrink-0" style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }} />
          <strong className="truncate" title={names[c]}>
            {names[c]}
          </strong>
          <span className="text-xs text-muted-foreground">{(c === 'w' ? game.whiteElo : game.blackElo) ?? ''}</span>
          <Captured fen={boardFen} color={c} />
        </span>
        {clk !== undefined && (
          <span
            className={cn(
              'rounded-md border border-border bg-muted px-2.5 py-0.5 font-semibold tabular-nums',
              toMove && 'border-foreground bg-foreground text-background',
            )}
          >
            {formatClock(clk)}
          </span>
        )}
      </div>
    );
  };
  const topColor = orientation === 'black' ? 'w' : 'b';
  const bottomColor = topColor === 'w' ? 'b' : 'w';
  const sans = pathTo(t, node.id)
    .slice(1)
    .map((k) => t.nodes[k].san);

  const buildPgn = () =>
    exportPgn({
      pgn: game.pgn,
      tree: t,
      review,
      clocks,
      shapes,
      annotator: stored ? annotatorOf(stored, method) : undefined,
    });

  const tabs = [
    review && { k: 'eval' as const, label: 'Evaluation' },
    clocks && { k: 'time' as const, label: 'Move times' },
    { k: 'explorer' as const, label: 'Explorer' },
    { k: 'share' as const, label: 'Share' },
  ].filter((x) => !!x);
  // an unreviewed game has no evaluation graph, and not every game has clock times
  const shownTab = tabs.some((x) => x.k === tab) ? tab : tabs[0].k;
  const reviewedWith = stored && (ENGINES[stored.engine as EngineId]?.label ?? stored.engine);
  const exploring = atMoves && !node.game && !retry;
  const openSummary = () =>
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('view');
      next.delete('ply');
      return next;
    });
  const retryProps = retry && {
    state: retry,
    names,
    onSolution: () => {
      if (retryMove)
        setRetry({
          ...retry,
          status: 'solution',
          results: { ...retry.results, [retryMove.ply]: nextResult(retry.results[retryMove.ply], 'shown') },
        });
    },
    onAgain: () => {
      // after a wrong move think again; after a check that failed, check the same move again
      if (retry.status === 'unknown' && retry.attempt) void attemptRetry(retry.attempt.uci);
      else setRetry({ ...retry, status: 'try', attempt: undefined, feedback: undefined });
    },
    onNext: () => retryNav(1),
    onPrev: () => retryNav(-1),
    onExit: () => setRetry(null),
  };
  /** once this game is reviewed: the newest loss still waiting in To review */
  const nextGame = (props: Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'className'>) =>
    review &&
    nextId && (
      <Button asChild {...props}>
        <Link to={reviewHref(nextId)}>
          Next game to review
          <Icon name="next" />
        </Link>
      </Button>
    );
  const atEnd = !!node.game && node.ply === total && total > 0;
  const doneCard = (className: string) =>
    retryDone &&
    !retry && (
      <RetryDone
        {...retryDone}
        className={className}
        onMissed={(missed) => startRetry(undefined, missed)}
        onClose={() => setRetryDone(null)}
        next={nextGame({ variant: 'outline' })}
      />
    );
  const evalGraph = review && (
    <EvalGraph whiteWin={review.whiteWin} moves={review.moves} current={mainPly} onSelect={go} phases={review.phases} />
  );
  const progressBar = (bulkActive || alone) && (
    <div>
      <progress value={bulkActive?.[0] || undefined} max={bulkActive?.[1]} className="w-full" />
      <p className="text-sm text-muted-foreground">
        {bulk.status === 'cancelling'
          ? alone
            ? 'Cancelling…'
            : 'Stopping…'
          : !bulkActive?.[0]
            ? 'Loading engine…'
            : alone
              ? `Analysing position ${bulkActive[0]} of ${bulkActive[1]}. You can leave this page meanwhile.`
              : `Bulk review is analysing this game: position ${bulkActive[0]} of ${bulkActive[1]}, whole run ${Math.round(bulkProgress(bulk) * 100)}%`}
      </p>
    </div>
  );
  const messages = (
    <>
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      {alone && bulk.notice && <p className="text-sm text-muted-foreground">{bulk.notice}</p>}
      {failure && <p className="text-sm text-destructive">{failure}</p>}
    </>
  );

  return (
    <>
      {/* --chrome is everything in the board's column except the board, so the page never scrolls: the page padding, player
          bars and controls, plus the top bar while there is one (960px and below). */}
      <div className={cn(TREE_GRID, 'review-stacked:content-start')}>
        {removing && (
          <RemoveGamesDialog
            ids={removing}
            onClose={() => setRemoving(null)}
            onDeleted={() => void navigate(backToGames().to, { replace: true })}
          />
        )}
        <header className="flex min-w-0 items-center gap-3 review-wide:col-start-2">
          <ShortMenu />
          {atMoves ? (
            <Button
              variant="outline"
              size="icon"
              onClick={openSummary}
              aria-label="Back to the game summary"
              title="Game summary"
            >
              <Icon name="back" />
            </Button>
          ) : (
            <Button asChild variant="outline" size="icon">
              <Link {...backToGames()} aria-label="All games" title="All games">
                <Icon name="back" />
              </Link>
            </Button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-lg leading-tight font-bold tracking-tight" title={gameTitle(game)}>
                {gameTitle(game)}
              </h1>
              {game.myResult && !exploring && (
                <Badge variant={game.myResult} className="shrink-0 review-short:hidden">
                  {game.myResult === 'win' ? 'You won' : game.myResult === 'loss' ? 'You lost' : 'Draw'}
                </Badge>
              )}
              <StarButton gameId={id} className={cn(atMoves && 'review-short:hidden')} />
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground" title={game.opening.name}>
              {game.opening.eco && `${game.opening.eco} `}
              {game.opening.name}
            </p>
            {/* a phone keeps the height for the board */}
            <p className={cn('truncate text-xs text-muted-foreground', atMoves && 'review-stacked:hidden')}>
              {gameInfo(game)}
            </p>
          </div>
          {!atMoves && (
            <Button
              variant="outline"
              size="icon"
              onClick={() => setRemoving([id])}
              aria-label="Delete this game"
              title="Delete this game"
            >
              <Icon name="trash" />
            </Button>
          )}
          {atMoves && !retry && ended === undefined && (
            <Button
              asChild
              variant="outline"
              size="icon"
              aria-label="Play from here against the engine"
              title="Play from here against the engine"
            >
              <Link to={node.game ? playGameHref(id, node.ply) : playHref(node.fen, game.myColor ?? turnOf(node.fen))}>
                <Icon name="swords" />
              </Link>
            </Button>
          )}
          {exploring ? (
            <Button onClick={() => go(mainPly)} title="Leave the variation">
              Back to game
            </Button>
          ) : (
            <Button
              variant="outline"
              size="icon"
              className="max-sm:hidden review-short:hidden"
              onClick={() => setHelp(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
            >
              <Icon name="keyboard" />
            </Button>
          )}
        </header>

        <Card
          className={cn(TREE_BOARD_CARD, 'review-short:flex review-short:gap-1.5', !atMoves && 'review-stacked:hidden')}
        >
          {playerBar(topColor)}
          <div className="flex gap-2">
            {ui.evalBar && <EvalBar whiteWin={whiteWin} score={scoreNow} orientation={orientation} ended={over100} />}
            <div className={TREE_BOARD}>
              <Board
                fen={boardFen}
                orientation={orientation}
                lastMove={lastMove}
                arrows={arrows}
                badge={badge}
                marks={marks}
                shapes={retry ? [] : (shapes[node.id] ?? [])}
                onShapes={retry ? undefined : (s) => setShapes((all) => ({ ...all, [node.id]: s }))}
                onMove={onBoardMove}
                movable={retry && retryMove ? retryMove.color : undefined}
                onWheelStep={
                  retry || !atMoves || !wide
                    ? undefined
                    : (d) => {
                        if (d > 0) {
                          const n = node.children[0];
                          if (n) select(n);
                        } else if (node.parent) select(node.parent);
                      }
                }
              />
              <TypedMove
                fen={boardFen}
                lastMove={lastMove}
                san={retry ? undefined : node.san}
                onMove={!retry || canTry ? onBoardMove : undefined}
                movable={retry && retryMove ? retryMove.color : undefined}
              />
            </div>
          </div>
          {playerBar(bottomColor)}
          {retryProps && retryMove && <RetryBar {...retryProps} />}
          {doneCard('mt-2 rounded-lg review-wide:hidden')}
          {atMoves && (
            <BoardControls
              className={cn(SHORT_CONTROLS, retryMove && 'review-stacked:hidden')}
              locked={!!retry}
              atStart={!node.parent}
              atEnd={!node.children[0]}
              onFirst={() => select(ROOT)}
              onPrev={() => node.parent && select(node.parent)}
              onNext={() => node.children[0] && select(node.children[0])}
              onLast={() => select(lineEnd(t, node.id))}
              autoplay={autoplay}
              onAutoplay={() => setAutoplay((v) => !v)}
              onFlip={() => setFlipped((v) => !v)}
              modes={
                review
                  ? {
                      mistakes: retryCandidates.length,
                      retrying: !!retry,
                      onRetry: toggleRetry,
                      moments: keyPlies.length,
                      anyMoments: allKeys.length > 0,
                      momentsOpen: keyOpen && !retry,
                      onMoments: toggleKey,
                    }
                  : undefined
              }
              ui={ui}
              onUi={setUi}
              live={liveOn}
              onLive={onLive}
              threat={liveOn && threat}
              onThreat={onThreat}
              onClearShapes={Object.values(shapes).some((s) => s.length) ? () => setShapes(() => ({})) : undefined}
            />
          )}
        </Card>

        {/* As tall as the board (size containment keeps its content from growing the row); the middle part scrolls. */}
        <Card flush className={TREE_PANEL_CARD}>
          {atMoves ? (
            <>
              {(progressBar || notice || failure || !review || live.notice || live.status === 'error') && (
                <div className="grid gap-1 border-b border-border px-4 py-2.5">
                  {progressBar}
                  {messages}
                  {!review && !progressBar && !arriving && (
                    <p className="text-sm text-muted-foreground">
                      {bulkPos >= 0 ? (
                        'Queued for bulk review.'
                      ) : (
                        <>
                          Not reviewed yet.{' '}
                          <Button variant="link" onClick={openSummary}>
                            Analyse this game
                          </Button>
                        </>
                      )}
                    </p>
                  )}
                  {live.notice && <p className="text-sm text-muted-foreground">{live.notice}</p>}
                  {live.status === 'error' && <p className="text-sm text-destructive">{live.error}</p>}
                </div>
              )}
              {doneCard('shrink-0 border-b border-border review-stacked:hidden')}
              {atEnd && review && nextId && !retry && !retryDone && (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5 text-sm text-muted-foreground">
                  End of the game
                  {nextGame({ size: 'sm' })}
                </div>
              )}
              {(retry || (keyOpen && review)) && (
                <div className="shrink-0 border-b border-border review-wide:max-h-[42%] review-wide:overflow-y-auto review-short:max-h-none">
                  {retryProps ? (
                    <RetryPanel {...retryProps} />
                  ) : (
                    <MoveCard
                      move={review?.moves[cardPly - 1]}
                      clock={clockLine(clocks?.spent[cardPly - 1], clocks?.clocks[cardPly - 1])}
                      keyPlies={keyPlies}
                      openingName={game.opening.name}
                      you={retryColor}
                      mine={retryColor && ui.myMoments}
                      onMine={(myMoments) => setUi({ myMoments })}
                      orientation={orientation}
                      onLine={addLineAt}
                      onPlayThrough={playThrough}
                      onRetry={startRetry}
                      prevKey={prevKey}
                      nextKey={nextKey}
                      onGo={goKey}
                      onClose={() => setKeyOpen(false)}
                    />
                  )}
                </div>
              )}
              <MoveList
                tree={t}
                current={node.id}
                review={review}
                clocks={clocks}
                aside={retry ? undefined : bookAside}
                compact={ui.compactMoves}
                // the lines would give the answers away while a mistake is being retried
                bestLines={!retry}
                hidden={unsolved ?? undefined}
                orientation={orientation}
                onSelect={select}
                onLine={addLineAt}
                onPromote={(nid) => setTree(promote(t, nid))}
                onDelete={(nid) => {
                  stopLine(); // the line playing may be the one that goes
                  const parent = t.nodes[nid]?.parent;
                  if (parent && pathTo(t, node.id).includes(nid)) setNodeId(parent);
                  const after = removeNode(t, nid);
                  setUndo({ id: Date.now(), before: t, after, nodeId: node.id });
                  setTree(after);
                }}
                onComment={(nid, text) => setTree(setComment(t, nid, text), true)}
              />
              <Tabs
                value={shownTab}
                onValueChange={(v) => setTab(v as Tab)}
                className="shrink-0 gap-0 border-t border-border p-3"
              >
                <TabsList className="review-short:justify-start review-short:overflow-x-auto">
                  {tabs.map((x) => (
                    <TabsTrigger
                      key={x.k}
                      value={x.k}
                      className="review-short:flex-none"
                      // After a mouse press the arrow keys go back to stepping through the moves. Not on click: the
                      // panel opened by the press can move the tab from under the pointer, and no click follows.
                      onPointerDown={(e) => {
                        const el = e.currentTarget;
                        window.addEventListener('pointerup', () => el.blur(), { once: true });
                      }}
                    >
                      {x.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
                <TabsContent value="eval" className="pt-3">
                  {evalGraph}
                </TabsContent>
                <TabsContent value="time" className="pt-3">
                  {clocks && (
                    <MoveTimeChart
                      spent={clocks.spent}
                      sans={game.moves}
                      moves={review?.moves}
                      current={mainPly}
                      onSelect={go}
                    />
                  )}
                </TabsContent>
                <TabsContent value="explorer" className="mt-3 h-52 flex-none overflow-y-auto">
                  <TablebasePanel
                    fen={node.fen}
                    enabled={ui.tablebase}
                    onEnable={() => setUi({ tablebase: true })}
                    onMove={(uci) => addLineAt(node.id, [uci])}
                  />
                  <ExplorerPanel
                    fen={node.fen}
                    sans={sans}
                    myColor={game.myColor}
                    enabled={ui.explorer}
                    token={ui.lichessToken}
                    onEnable={() => setUi({ explorer: true })}
                    onMove={(uci) => addLineAt(node.id, [uci])}
                  />
                </TabsContent>
                <TabsContent value="share" className="pt-3">
                  <ExportMenu
                    fen={node.fen}
                    link={`${window.location.origin}${window.location.pathname}?view=moves${mainPly ? `&ply=${mainPly}` : ''}`}
                    analysis={analysisHref(node.fen, orientation)}
                    buildPgn={buildPgn}
                    gameUrl={game.url}
                    fileName={`${game.white}-vs-${game.black}-${game.playedAt.slice(0, 10)}-review.pgn`.replace(
                      /[^\w.-]+/g,
                      '_',
                    )}
                  />
                </TabsContent>
              </Tabs>
            </>
          ) : (
            <>
              <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 max-sm:px-4">
                {arriving ? (
                  <Skeleton className="h-60 w-full" />
                ) : askSetup && !inBulk ? (
                  <SetupPanel
                    prefs={prefs}
                    reviewed={!!review}
                    joins={joins ? { engine: bulk.engine, depth: bulk.depth } : undefined}
                    onEngine={setEngine}
                    onDepth={(depth) => updatePrefs({ depth })}
                  />
                ) : review ? (
                  <>
                    {evalGraph}
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <span className="text-sm text-fg-2">Review method</span>
                      <MethodPicker compact value={method} onChange={setMethod} />
                    </div>
                    <SummaryPanel
                      review={review}
                      names={
                        retryColor
                          ? { w: retryColor === 'w' ? 'You' : game.white, b: retryColor === 'b' ? 'You' : game.black }
                          : names
                      }
                      elos={{ w: game.whiteElo, b: game.blackElo }}
                      currentPly={mainPly}
                      onGo={go}
                    />
                    {left && (
                      <div className="rounded-xl bg-muted px-3 py-2">
                        <BookNote exit={left} game={game} />
                      </div>
                    )}
                  </>
                ) : (
                  !bulkActive && (
                    <p className="text-sm text-muted-foreground">
                      Queued for bulk review ({bulkPos + 1} of {bulk.queue.length}). The numbers appear here when it is
                      done.
                    </p>
                  )
                )}
                <LessonNote gameId={id} />
                {review && stored && !showSetup && !inBulk && (
                  <p className="text-xs text-muted-foreground">
                    {outdated
                      ? 'Reviewed by an older version, with short engine lines. '
                      : `Reviewed with ${reviewedWith}, depth ${stored.depth}. Every method scores the same analysis. `}
                    <Button variant="link" onClick={() => setShowSetup(true)}>
                      Analyse again
                    </Button>
                    {' · '}
                    <Button asChild variant="link">
                      <Link to={`/puzzles/guess/${id}`}>Guess the moves</Link>
                    </Button>
                  </p>
                )}
                {steps && <ListSteps steps={steps} className="review-wide:hidden" />}
              </div>
              <div className="grid gap-2 rounded-b-2xl border-t border-border bg-card p-4 review-stacked:sticky review-stacked:bottom-0">
                {steps && <ListSteps steps={steps} className="review-stacked:hidden" />}
                {progressBar}
                {messages}
                <div className="flex flex-wrap gap-2">
                  {bulkPos > 0 && (
                    <Button
                      variant="outline"
                      size="lg"
                      className="px-4"
                      disabled={starting}
                      onClick={() => void start()}
                      title="Put this game first in the queue"
                    >
                      Analyse next
                    </Button>
                  )}
                  {alone ? (
                    <Button
                      variant="outline"
                      size="lg"
                      className="flex-1"
                      disabled={bulk.status === 'cancelling'}
                      onClick={() => bulkReview().cancel()}
                    >
                      Cancel
                    </Button>
                  ) : askSetup && !inBulk && !arriving ? (
                    <>
                      <Button size="lg" className="flex-1" disabled={starting} onClick={() => void start()}>
                        {joins ? 'Analyse next' : review ? 'Analyse again' : 'Analyse game'}
                      </Button>
                      <Button
                        variant="outline"
                        size="lg"
                        className="px-4"
                        onClick={() => (review ? setShowSetup(false) : openMoves())}
                      >
                        {review ? 'Cancel' : 'Go to the moves'}
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="lg" className="flex-1" onClick={openMoves}>
                        {!review ? 'Go to the moves' : node.id === ROOT ? 'Go through the moves' : 'Continue review'}
                      </Button>
                      {nextGame({ variant: 'outline', size: 'lg', className: 'flex-1 px-4' })}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </Card>
      </div>

      {undo && undo.after === t && (
        <UndoBar
          key={undo.id}
          label="Variation deleted"
          onUndo={() => {
            stopLine();
            setAutoplay(false);
            setTree(undo.before);
            setNodeId(undo.nodeId);
            setUndo(null);
          }}
          onDone={() => setUndo(null)}
        />
      )}
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
    </>
  );
}
