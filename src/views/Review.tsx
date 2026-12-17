import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import EvalGraph from '../charts/EvalGraph';
import MoveTimeChart from '../charts/MoveTimeChart';
import { putReviews } from '../db/gameFacts';
import { db, type Shape } from '../db/schema';
import { createReviewEngine, reviewLimits, reviewPoolSize } from '../engine/reviewEngine';
import { ENGINES, type EngineId } from '../engine/engines';
import { loadPrefs, savePrefs, type ReviewPrefs } from '../engine/prefs';
import type { UciEngine } from '../engine/uci';
import { AbortError, analyzeGame, gameFens } from '../review/analyzeGame';
import { bestMoveColor, engineArrows } from '../review/arrows';
import Board, { type BoardArrow } from '../review/Board';
import { buildReview, makeStoredReview } from '../review/buildReview';
import { formatClock, parseClocks } from '../review/clocks';
import { nullMoveFen } from '../review/lines';
import { exportPgn } from '../review/pgnExport';
import { detectPhases } from '../review/phases';
import { judgeAttempt, judgeByWin, retryList } from '../review/retry';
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
  sameGame,
  setComment,
  type MoveTree,
} from '../review/tree';
import { bulkProgress, useBulkReview } from '../review/bulkReview';
import { REVIEW_MULTIPV, REVIEW_VERSION, type Cls, type MoveReview } from '../review/types';
import { useUiPrefs } from '../review/uiPrefs';
import { useLiveEngine } from '../review/useLiveEngine';
import { moverPct, winPct } from '../review/winProbability';
import BoardControls from '../review/ui/BoardControls';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import ExportMenu from '../review/ui/ExportMenu';
import MoveCard from '../review/ui/MoveCard';
import EvalBar from '../review/ui/EvalBar';
import MoveList from '../review/ui/MoveList';
import RetryPanel, { type RetryState } from '../review/ui/RetryPanel';
import SetupPanel from '../review/ui/SetupPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import Icon from '../ui/Icon';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import SummaryPanel from '../review/ui/SummaryPanel';
import TablebasePanel from '../review/ui/TablebasePanel';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const KEY_MOMENTS = new Set<Cls>(['brilliant', 'great', 'miss', 'mistake', 'blunder']);
const START_SET: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const GLYPH: Record<string, string> = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };

type Status = 'idle' | 'loading' | 'running';
type Tab = 'eval' | 'time' | 'explorer' | 'share';

/** Pieces each side has captured (from the opponent's missing pieces) and the material balance. */
function material(fen: string) {
  const board = fen.split(' ')[0];
  const count = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>,
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>,
  };
  for (const ch of board) {
    const t = ch.toLowerCase();
    if (!(t in START_SET)) continue;
    count[ch === t ? 'b' : 'w'][t]++;
  }
  const captured = (by: 'w' | 'b') => {
    const opp = count[by === 'w' ? 'b' : 'w'];
    return (['q', 'r', 'b', 'n', 'p'] as const).flatMap(
      (t) => Array(Math.max(0, START_SET[t] - opp[t])).fill(t) as string[],
    );
  };
  const sum = (c: Record<string, number>) => Object.entries(c).reduce((a, [t, n]) => a + VALUE[t] * n, 0);
  return { captured, diff: sum(count.w) - sum(count.b) };
}

/** The stored engine lines of the position before a reviewed move. */
const storedLines = (m: MoveReview) => m.alternatives.map((a) => ({ ...a.score, pv: a.pv }));

export default function Review() {
  const { id = '' } = useParams();
  const [search, setSearch] = useSearchParams();
  const startPly = Number(search.get('ply')) || 0;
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
  const annotation = useLiveQuery(async () => (await db.annotations.get(id)) ?? null, [id]);

  const [prefs, setPrefs] = useState<ReviewPrefs>(loadPrefs);
  const [ui, setUi] = useUiPrefs();
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState<[number, number]>([0, 1]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const [tree, setTree] = useState<MoveTree | null>(null);
  const [shapes, setShapes] = useState<Record<string, Shape[]>>({});
  const loadedFor = useRef<string | null>(null);
  const [nodeId, setNodeId] = useState(ROOT);
  const [flipped, setFlipped] = useState(false);
  const [tab, setTab] = useState<Tab>('eval');
  const [keyOpen, setKeyOpen] = useState(false);
  /** the game move the key-moments panel describes: it stays while a variation from it is explored */
  const [cardPly, setCardPly] = useState(0);
  const [liveOn, setLiveOn] = useState(false);
  const [threat, setThreat] = useState(false);
  const [retry, setRetry] = useState<RetryState | null>(null);
  const [autoplay, setAutoplay] = useState(false);
  const [help, setHelp] = useState(false);
  const [queue, setQueue] = useState<string[]>([]);
  const bulk = useBulkReview();

  const updatePrefs = useCallback((p: ReviewPrefs) => {
    setPrefs(p);
    savePrefs(p);
  }, []);
  const setEngine = useCallback((engine: EngineId) => updatePrefs({ ...loadPrefs(), engine }), [updatePrefs]);
  const play = useSounds(ui.sounds);

  useEffect(() => () => abortRef.current?.abort(), []);

  const fens = useMemo(() => (game ? gameFens(game.moves) : []), [game]);
  const baseTree = useMemo(() => (game ? fromMoves(game.moves) : null), [game]);
  const review = useMemo(() => {
    if (!game || !stored || stored.version < 1 || stored.plies.length !== game.moves.length + 1) return null;
    return buildReview(game, stored.plies);
  }, [game, stored]);
  const outdated = Boolean(review && stored && stored.version < REVIEW_VERSION);
  const clocks = useMemo(() => (game ? parseClocks(game.pgn, game.timeControl, game.moves.length) : null), [game]);
  const phases = useMemo(() => detectPhases(fens, game?.opening.plies ?? 0), [fens, game]);

  // load saved variations/shapes once per game
  useEffect(() => {
    if (!game || !baseTree || annotation === undefined || loadedFor.current === game.id) return;
    loadedFor.current = game.id;
    if (annotation && sameGame(annotation.tree, baseTree)) {
      setTree(annotation.tree);
      setShapes(annotation.shapes ?? {});
    } else {
      setTree(baseTree);
      setShapes({});
    }
    // ?ply=N opens the game at the position after move N (e.g. from a puzzle)
    setNodeId(startPly > 0 && startPly <= game.moves.length ? gameNodeId(startPly) : ROOT);
  }, [game, baseTree, annotation, startPly]);

  // persist them (debounced); nothing is stored for an untouched game
  useEffect(() => {
    if (!game || !tree || loadedFor.current !== game.id) return;
    const t = setTimeout(() => {
      const nodes = Object.values(tree.nodes);
      const used = nodes.some((n) => !n.game || n.comment) || Object.values(shapes).some((s) => s.length);
      if (used) void db.annotations.put({ gameId: game.id, tree, shapes, updatedAt: new Date().toISOString() });
      else void db.annotations.delete(game.id);
    }, 500);
    return () => clearTimeout(t);
  }, [game, tree, shapes]);

  const t = tree ?? baseTree;
  const node = t?.nodes[nodeId] ?? t?.nodes[ROOT];
  const mainPly = t && node ? mainlinePly(t, node.id) : 0;
  const total = game ? game.moves.length : 0;
  if (node?.game && !queue.length && cardPly !== node.ply) setCardPly(node.ply);

  // back at the numbers: whatever was running over the moves ends
  useEffect(() => {
    if (atMoves) return;
    setRetry(null);
    setKeyOpen(false);
    setAutoplay(false);
    setQueue([]);
  }, [atMoves]);

  // move sounds when stepping forward one move
  const prevNode = useRef<string>(ROOT);
  useEffect(() => {
    if (!t || !node) return;
    if (node.parent === prevNode.current && node.san) play(soundForSan(node.san));
    prevNode.current = node.id;
  }, [node, t, play]);

  const select = useCallback(
    (nid: string) => {
      setQueue([]);
      setNodeId(nid);
      openMoves();
    },
    [openMoves],
  );
  const go = useCallback((p: number) => select(gameNodeId(Math.max(0, Math.min(total, p)))), [select, total]);

  const addLineAt = useCallback(
    (parentId: string, ucis: string[], i = ucis.length - 1) => {
      if (!t) return;
      const r = addLine(t, parentId, ucis);
      setTree(r.tree);
      select(r.ids[i] ?? r.ids.at(-1) ?? parentId);
    },
    [t, select],
  );

  const playThrough = useCallback(
    (parentId: string, ucis: string[]) => {
      if (!t) return;
      const r = addLine(t, parentId, ucis);
      setTree(r.tree);
      setNodeId(parentId);
      setQueue(r.ids);
    },
    [t],
  );

  // step through a queued line, then autoplay
  useEffect(() => {
    if (!queue.length) return;
    const h = setTimeout(() => {
      setNodeId(queue[0]);
      setQueue((q) => q.slice(1));
    }, 750);
    return () => clearTimeout(h);
  }, [queue]);

  useEffect(() => {
    if (!autoplay || !t || !node) return;
    const n = t.nodes[node.id].children[0];
    if (!n) {
      setAutoplay(false);
      return;
    }
    const h = setTimeout(() => setNodeId(n), ui.autoplayMs);
    return () => clearTimeout(h);
  }, [autoplay, node, t, ui.autoplayMs]);

  // ----- live engine
  // Positions with no stored review eval (user variations, or an unreviewed game) still feed the
  // eval bar, lichess-style: the engine runs quietly (1 line) even when the live engine is off.
  const hasStoredEval = !!(node?.game && review);
  // It also draws the best-move arrow in variations, which takes a 2nd line to tell an only move from a best move.
  const variationArrows = ui.arrows && !!node && !node.game;
  const quietEngine = !liveOn && !hasStoredEval && (ui.evalBar || variationArrows);
  const searchFen = node ? (threat && liveOn ? nullMoveFen(node.fen) : node.fen) : null;
  const live = useLiveEngine(
    (liveOn || quietEngine) && !retry,
    searchFen,
    liveOn ? Math.max(2, ui.liveLines) : variationArrows ? 2 : 1,
    prefs.engine,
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
    (ply?: number) => {
      if (!review) return;
      const list = ply && !retryCandidates.some((m) => m.ply === ply) ? [review.moves[ply - 1]] : retryCandidates;
      const idx = ply
        ? Math.max(
            0,
            list.findIndex((m) => m.ply === ply),
          )
        : 0;
      setRetry({ list, idx, status: 'try', results: {} });
      setKeyOpen(false);
      setAutoplay(false);
      setQueue([]);
      setNotice('');
      openMoves();
      if (list[idx]) setNodeId(gameNodeId(list[idx].ply - 1));
    },
    [review, retryCandidates, openMoves],
  );
  const retryMove = retry?.list[retry.idx];

  const probe = live.probe;
  const attemptRetry = useCallback(
    async (uci: string) => {
      if (!retry || !retryMove) return;
      let san: string;
      let after: string;
      let mate: boolean;
      try {
        const c = new Chess(retryMove.fenBefore);
        const mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
        san = mv.san;
        after = c.fen();
        mate = c.isCheckmate();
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
                        ? 'That is the move you played in the game.'
                        : "That's not it. Try again.",
                results: { ...r.results, [m.ply]: r.results[m.ply] === 'failed' ? 'failed' : ok ? 'solved' : 'failed' },
              }
            : r,
        );
      };
      setRetry({ ...retry, status: 'checking', attempt: { uci, san } });
      const verdict = mate ? 'best' : judgeAttempt(m, uci);
      if (verdict !== 'unknown') {
        finish(verdict);
        return;
      }
      try {
        const line = await probe(after, 14);
        const winAttempt = line ? moverPct(winPct(line), m.color) : 50;
        finish(judgeByWin(m.winBefore, winAttempt));
      } catch {
        finish('bad');
      }
    },
    [retry, retryMove, probe, play],
  );

  const retryNav = (d: 1 | -1) =>
    setRetry((r) => {
      if (!r) return r;
      const idx = r.idx + d;
      if (idx < 0) return r;
      if (idx >= r.list.length) {
        const solved = Object.values(r.results).filter((x) => x === 'solved').length;
        setNotice(`Retry finished: ${solved} of ${r.list.length} solved.`);
        return null;
      }
      const results = r.results[r.list[r.idx].ply]
        ? r.results
        : { ...r.results, [r.list[r.idx].ply]: 'skipped' as const };
      setNodeId(gameNodeId(r.list[idx].ply - 1));
      return { ...r, idx, status: 'try', attempt: undefined, feedback: undefined, results };
    });

  // ----- board interaction
  const onBoardMove = useCallback(
    (uci: string) => {
      if (retry) {
        if (retry.status === 'try' || retry.status === 'wrong') void attemptRetry(uci);
        return;
      }
      if (!t || !node) return;
      const r = addMove(t, node.id, uci);
      if (!r) return;
      setTree(r.tree);
      select(r.id);
    },
    [retry, attemptRetry, t, node, select],
  );

  const bestUciHere = (): string | undefined => {
    if (!node) return undefined;
    if ((liveOn ? !threat : variationArrows) && live.fen === node.fen && live.lines[0]?.pv[0])
      return live.lines[0].pv[0];
    if (node.game && review && node.ply < review.moves.length) return review.moves[node.ply].bestUci;
    return undefined;
  };

  // ----- keyboard
  const keyPlies = review ? review.moves.filter((m) => KEY_MOMENTS.has(m.cls)).map((m) => m.ply) : [];
  const prevKey = [...keyPlies].reverse().find((p) => p < mainPly);
  const nextKey = keyPlies.find((p) => p > mainPly);
  const goKey = (ply: number) => {
    setRetry(null);
    setKeyOpen(true);
    go(ply);
  };
  const toggleKey = () => {
    if (keyOpen && !retry) setKeyOpen(false);
    else goKey(keyPlies.includes(mainPly) ? mainPly : (nextKey ?? keyPlies[0]));
  };
  const toggleRetry = () => {
    if (retry) setRetry(null);
    else startRetry();
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const tg = e.target as HTMLElement;
    if (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey)
      return;
    if (!t || !node) return;
    // menus, tabs and dropdowns use the same keys themselves
    if (e.defaultPrevented || tg.closest?.('[data-slot=popover-content], [role=tab], [role=combobox], [role=listbox]'))
      return;
    const k = e.key;
    const siblings = node.parent ? t.nodes[node.parent].children : [ROOT];
    const si = siblings.indexOf(node.id);
    const handled = () => e.preventDefault();
    if (k === 'Escape') {
      if (help) setHelp(false);
      else if (retry) setRetry(null);
      else setKeyOpen(false);
      return;
    }
    if (retry && (k === 'ArrowLeft' || k === 'ArrowRight')) return;
    switch (k) {
      case 'ArrowRight': {
        handled();
        const n = node.children[0];
        if (n) select(n);
        break;
      }
      case 'ArrowLeft':
        handled();
        if (node.parent) select(node.parent);
        break;
      case 'Home':
        handled();
        select(ROOT);
        break;
      case 'End':
        handled();
        select(lineEnd(t, node.id));
        break;
      case 'ArrowUp':
        handled();
        select(siblings.length > 1 ? siblings[(si - 1 + siblings.length) % siblings.length] : ROOT);
        break;
      case 'ArrowDown':
        handled();
        select(siblings.length > 1 ? siblings[(si + 1) % siblings.length] : lineEnd(t, node.id));
        break;
      case ' ': {
        handled();
        const b = bestUciHere();
        if (b) onBoardMove(b);
        break;
      }
      case 'l':
      case 'L':
        setLiveOn((v) => !v);
        break;
      case 'x':
      case 'X':
        setLiveOn(true);
        setThreat((v) => !v);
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

  async function start() {
    if (!game) return;
    setError('');
    setNotice('');
    setStatus('loading');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let engines: UciEngine[] = [];
    try {
      // one engine per few positions at most: a very short game doesn't need the whole pool
      const size = Math.min(reviewPoolSize(prefs.engine, prefs.mode), Math.ceil((game.moves.length + 1) / 4));
      const started = await Promise.allSettled(Array.from({ length: size }, () => createReviewEngine(prefs.engine)));
      const created = started.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      engines = created.map((c) => c.engine);
      if (!created.length) {
        throw started[0].status === 'rejected' ? started[0].reason : new Error('The engine could not start.');
      }
      const { notice, used } = created[0];
      if (notice) setNotice(notice);
      if (ctrl.signal.aborted) throw new AbortError();
      setStatus('running');
      setProgress([0, game.moves.length + 1]);
      const plies = await analyzeGame(game, engines, {
        depth: prefs.depth,
        multipv: REVIEW_MULTIPV,
        ...reviewLimits(used, prefs.depth),
        signal: ctrl.signal,
        onProgress: (d, tot) => setProgress([d, tot]),
      });
      await putReviews(db, [makeStoredReview(game, plies, used, prefs.depth)]);
      setShowSetup(false);
    } catch (e) {
      if (!(e instanceof AbortError)) setError((e as Error).message || 'Review failed');
    } finally {
      for (const e of engines) e.terminate();
      abortRef.current = null;
      setStatus('idle');
    }
  }

  if (game === undefined || (game && !t)) return <p className="text-sm text-muted-foreground">Loading…</p>;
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
  const busy = status !== 'idle';
  const pct = Math.round((progress[0] / Math.max(1, progress[1])) * 100);
  const askSetup = !review || showSetup;
  // this game is waiting in, or being analysed by, a bulk review run
  const bulkPos = bulk.queue.indexOf(game.id);
  const bulkActive = bulk.active[game.id];
  const inBulk = bulkPos >= 0 || !!bulkActive;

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
      try {
        const c = new Chess(retryMove.fenBefore);
        c.move({
          from: retry.attempt.uci.slice(0, 2),
          to: retry.attempt.uci.slice(2, 4),
          promotion: retry.attempt.uci[4],
        });
        if (retry.status !== 'wrong') boardFen = c.fen();
        const col = retry.status === 'right' ? '#2f8f5b' : retry.status === 'wrong' ? '#c4493b' : '#888';
        marks = [
          { square: retry.attempt.uci.slice(0, 2), color: col },
          { square: retry.attempt.uci.slice(2, 4), color: col },
        ];
        if (retry.status !== 'wrong')
          lastMove = { from: retry.attempt.uci.slice(0, 2), to: retry.attempt.uci.slice(2, 4) };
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
  const scoreNow = retry
    ? undefined
    : liveTop
      ? { cp: liveTop.cp, mate: liveTop.mate }
      : node.game && review
        ? review.scores[node.ply]
        : undefined;
  const whiteWin = retry ? 50 : liveTop ? winPct(liveTop) : node.game && review ? review.whiteWin[node.ply] : undefined;

  // ----- player bars
  const mat = material(boardFen);
  const clockAt = (c: 'w' | 'b') => {
    if (!clocks) return undefined;
    for (let p = mainPly; p >= 1; p--)
      if ((p % 2 === 1) === (c === 'w') && clocks.clocks[p - 1] !== undefined) return clocks.clocks[p - 1];
    return clocks.base;
  };
  const playerBar = (c: 'w' | 'b') => {
    const caps = mat.captured(c);
    const adv = c === 'w' ? mat.diff : -mat.diff;
    const clk = clockAt(c);
    const toMove = boardFen.split(' ')[1] === c;
    return (
      <div className="flex min-h-8 items-center justify-between gap-2 px-0.5 py-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <i className="sq" style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }} />
          <strong>{names[c]}</strong>
          <span className="text-xs text-muted-foreground">{(c === 'w' ? game.whiteElo : game.blackElo) ?? ''}</span>
          <span className="text-base tracking-[-2px] text-muted-foreground" title="Captured pieces">
            {caps.map((p, i) => (
              <span key={i}>{GLYPH[p]}</span>
            ))}
            {adv > 0 && <span className="text-xs text-muted-foreground"> +{adv}</span>}
          </span>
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
      annotator: stored
        ? `Chess Stats (${ENGINES[stored.engine as EngineId]?.label ?? stored.engine}, depth ${stored.depth})`
        : undefined,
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
  const evalGraph = review && (
    <EvalGraph whiteWin={review.whiteWin} moves={review.moves} current={mainPly} onSelect={go} phases={phases} />
  );
  const progressBar = (busy || bulkActive) && (
    <div>
      <progress
        value={bulkActive ? bulkActive[0] : status === 'loading' ? undefined : progress[0]}
        max={bulkActive ? bulkActive[1] : progress[1]}
        className="w-full"
      />
      <p className="text-sm text-muted-foreground">
        {bulkActive
          ? `Bulk review is analysing this game: position ${bulkActive[0]} of ${bulkActive[1]}, whole run ${Math.round(bulkProgress(bulk) * 100)}%`
          : status === 'loading'
            ? 'Loading engine…'
            : `Analysing position ${progress[0]} of ${progress[1]} (${pct}%)`}
      </p>
    </div>
  );
  const messages = (
    <>
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </>
  );

  return (
    <>
      {/* --chrome is everything in the board's column except the board, so the page never scrolls: the page padding, player
          bars and controls, plus the top bar while there is one (960px and below). */}
      <div className="grid flex-1 gap-x-5 gap-y-3 [--chrome:176px] [--panel-min:320px] min-[961px]:[--chrome:108px] min-[1280px]:[--panel-min:370px] review-wide:grid-cols-[minmax(0,clamp(420px,calc(100dvh-var(--chrome)),940px))_minmax(var(--panel-min),1fr)] review-wide:grid-rows-[auto_minmax(0,1fr)]">
        <header className="flex min-w-0 items-center gap-3 review-wide:col-start-2">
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
              <Link to="/games" aria-label="All games" title="All games">
                <Icon name="back" />
              </Link>
            </Button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-lg leading-tight font-bold tracking-tight">
                {game.white} vs {game.black}
              </h1>
              {game.myResult && !exploring && (
                <Badge variant={game.myResult} className="shrink-0">
                  {game.myResult === 'win' ? 'You won' : game.myResult === 'loss' ? 'You lost' : 'Draw'}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground" title={game.opening.name}>
              {game.opening.eco && `${game.opening.eco} `}
              {game.opening.name}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {game.result} · {game.timeControl} · {PLATFORM_LABEL[game.platform]} ·{' '}
              {new Date(game.playedAt).toLocaleDateString(undefined, {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </p>
          </div>
          {exploring ? (
            <Button onClick={() => go(mainPly)} title="Leave the variation">
              Back to game
            </Button>
          ) : (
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
          )}
        </header>

        <Card
          className={cn(
            '@container px-3 py-2 max-sm:px-2.5 max-sm:py-2',
            'review-stacked:mx-auto review-stacked:w-full review-stacked:max-w-[max(340px,calc(100dvh-var(--chrome)))]',
            'review-wide:col-start-1 review-wide:row-span-2 review-wide:row-start-1 review-wide:self-start',
            !atMoves && 'review-stacked:hidden',
          )}
        >
          {playerBar(topColor)}
          <div className="flex gap-2">
            {ui.evalBar && <EvalBar whiteWin={whiteWin} score={scoreNow} orientation={orientation} />}
            <div className="min-w-0 flex-1">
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
                  retry || !atMoves
                    ? undefined
                    : (d) => {
                        if (d > 0) {
                          const n = node.children[0];
                          if (n) select(n);
                        } else if (node.parent) select(node.parent);
                      }
                }
              />
            </div>
          </div>
          {playerBar(bottomColor)}
          {atMoves && (
            <BoardControls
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
                      momentsOpen: keyOpen && !retry,
                      onMoments: toggleKey,
                    }
                  : undefined
              }
              ui={ui}
              onUi={setUi}
              live={liveOn}
              onLive={setLiveOn}
              threat={liveOn && threat}
              onThreat={(on) => {
                if (on) setLiveOn(true);
                setThreat(on);
              }}
              onClearShapes={Object.values(shapes).some((s) => s.length) ? () => setShapes({}) : undefined}
            />
          )}
        </Card>

        {/* As tall as the board (size containment keeps its content from growing the row); the middle part scrolls. */}
        <Card
          flush
          className="flex flex-col review-stacked:overflow-visible review-wide:col-start-2 review-wide:min-h-120 review-wide:overflow-y-auto review-wide:[contain:size]"
        >
          {atMoves ? (
            <>
              {(progressBar || notice || error || !review || live.status === 'error') && (
                <div className="grid gap-1 border-b border-border px-4 py-2.5">
                  {progressBar}
                  {messages}
                  {!review && !progressBar && (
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
                  {live.status === 'error' && <p className="text-sm text-destructive">{live.error}</p>}
                </div>
              )}
              {(retry || (keyOpen && review)) && (
                <div className="shrink-0 border-b border-border review-wide:max-h-[42%] review-wide:overflow-y-auto">
                  {retry ? (
                    <RetryPanel
                      state={retry}
                      names={names}
                      onSolution={() => {
                        if (retryMove)
                          setRetry({
                            ...retry,
                            status: 'solution',
                            results: { ...retry.results, [retryMove.ply]: retry.results[retryMove.ply] ?? 'failed' },
                          });
                      }}
                      onAgain={() => setRetry({ ...retry, status: 'try', attempt: undefined, feedback: undefined })}
                      onNext={() => retryNav(1)}
                      onPrev={() => retryNav(-1)}
                      onExit={() => setRetry(null)}
                    />
                  ) : (
                    <MoveCard
                      move={review?.moves[cardPly - 1]}
                      keyPlies={keyPlies}
                      openingName={game.opening.name}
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
                compact={ui.compactMoves}
                // the lines would give the answers away while a mistake is being retried
                bestLines={!retry}
                orientation={orientation}
                onSelect={select}
                onLine={addLineAt}
                onPromote={(nid) => setTree(promote(t, nid))}
                onDelete={(nid) => {
                  const parent = t.nodes[nid]?.parent;
                  if (parent && pathTo(t, node.id).includes(nid)) setNodeId(parent);
                  setTree(removeNode(t, nid));
                }}
                onComment={(nid) => {
                  const text = window.prompt('Comment for this move', t.nodes[nid]?.comment ?? '');
                  if (text !== null) setTree(setComment(t, nid, text.trim()));
                }}
              />
              <Tabs
                value={shownTab}
                onValueChange={(v) => setTab(v as Tab)}
                className="shrink-0 gap-0 border-t border-border p-3"
              >
                <TabsList>
                  {tabs.map((x) => (
                    <TabsTrigger
                      key={x.k}
                      value={x.k}
                      // after a click the arrow keys go back to stepping through the moves
                      onClick={(e) => e.detail > 0 && e.currentTarget.blur()}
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
                {askSetup && !inBulk ? (
                  <SetupPanel
                    prefs={prefs}
                    reviewed={!!review}
                    busy={busy}
                    onEngine={setEngine}
                    onDepth={(depth) => updatePrefs({ ...prefs, depth })}
                  />
                ) : review ? (
                  <>
                    {evalGraph}
                    <SummaryPanel
                      review={review}
                      names={
                        retryColor
                          ? { w: retryColor === 'w' ? 'You' : game.white, b: retryColor === 'b' ? 'You' : game.black }
                          : names
                      }
                      elos={{ w: game.whiteElo, b: game.blackElo }}
                      phases={phases}
                      currentPly={mainPly}
                      onGo={go}
                    />
                  </>
                ) : (
                  !bulkActive && (
                    <p className="text-sm text-muted-foreground">
                      Queued for bulk review ({bulkPos + 1} of {bulk.queue.length}). The numbers appear here when it is
                      done.
                    </p>
                  )
                )}
                {review && stored && !showSetup && !inBulk && (
                  <p className="text-xs text-muted-foreground">
                    {outdated
                      ? 'Reviewed by an older version, with short engine lines. '
                      : `Reviewed with ${reviewedWith}, depth ${stored.depth}. `}
                    <Button variant="link" onClick={() => setShowSetup(true)}>
                      Analyse again
                    </Button>
                  </p>
                )}
              </div>
              <div className="grid gap-2 rounded-b-2xl border-t border-border bg-card p-4 review-stacked:sticky review-stacked:bottom-0">
                {progressBar}
                {messages}
                <div className="flex gap-2">
                  {busy ? (
                    <Button variant="outline" size="lg" className="flex-1" onClick={() => abortRef.current?.abort()}>
                      Cancel
                    </Button>
                  ) : askSetup && !inBulk ? (
                    <>
                      <Button size="lg" className="flex-1" onClick={() => void start()}>
                        {review ? 'Analyse again' : 'Analyse game'}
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
                    <Button size="lg" className="flex-1" onClick={openMoves}>
                      {!review ? 'Go to the moves' : node.id === ROOT ? 'Start review' : 'Continue review'}
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </Card>
      </div>

      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
    </>
  );
}
