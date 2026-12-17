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
import { DEPTHS, loadPrefs, savePrefs, type ReviewPrefs } from '../engine/prefs';
import type { UciEngine } from '../engine/uci';
import { AbortError, analyzeGame, gameFens } from '../review/analyzeGame';
import { bestMoveColor, engineArrows } from '../review/arrows';
import Board, { type BoardArrow } from '../review/Board';
import { buildReview, makeStoredReview } from '../review/buildReview';
import { formatClock, parseClocks } from '../review/clocks';
import EnginePicker from '../review/EnginePicker';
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
import EnginePanel from '../review/ui/EnginePanel';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import ExportMenu from '../review/ui/ExportMenu';
import MoveCard from '../review/ui/MoveCard';
import EvalBar from '../review/ui/EvalBar';
import MoveList from '../review/ui/MoveList';
import RetryPanel, { type RetryState } from '../review/ui/RetryPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import Icon from '../ui/Icon';
import { PLATFORM_LABEL } from '../ui/reviewQueue';
import SummaryPanel from '../review/ui/SummaryPanel';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const KEY_MOMENTS = new Set<Cls>(['brilliant', 'great', 'miss', 'mistake', 'blunder']);
const START_SET: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const GLYPH: Record<string, string> = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };

type Status = 'idle' | 'loading' | 'running';
type Tab = 'review' | 'analysis' | 'explorer' | 'share';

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

const CTL_BTN = 'h-9 min-w-10 px-2.5 @max-[500px]:min-w-0 @max-[500px]:flex-1 @max-[500px]:px-0';

export default function Review() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const startPly = Number(search.get('ply')) || 0;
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
  const [tab, setTab] = useState<Tab>('review');
  const [graph, setGraph] = useState<'eval' | 'time'>('eval');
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

  // move sounds when stepping forward one move
  const prevNode = useRef<string>(ROOT);
  useEffect(() => {
    if (!t || !node) return;
    if (node.parent === prevNode.current && node.san) play(soundForSan(node.san));
    prevNode.current = node.id;
  }, [node, t, play]);

  const select = useCallback((nid: string) => {
    setQueue([]);
    setNodeId(nid);
  }, []);
  const go = useCallback((p: number) => select(gameNodeId(Math.max(0, Math.min(total, p)))), [select, total]);

  const addLineAt = useCallback(
    (parentId: string, ucis: string[]) => {
      if (!t) return;
      const r = addLine(t, parentId, ucis);
      setTree(r.tree);
      select(r.ids.at(-1) ?? parentId);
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
  // eval bar, lichess-style: the engine runs quietly (1 line) even when the Engine panel is off.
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
      setAutoplay(false);
      if (list[idx]) setNodeId(gameNodeId(list[idx].ply - 1));
    },
    [review, retryCandidates],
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

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const tg = e.target as HTMLElement;
    if (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey)
      return;
    if (!t || !node) return;
    const k = e.key;
    const siblings = node.parent ? t.nodes[node.parent].children : [ROOT];
    const si = siblings.indexOf(node.id);
    const handled = () => e.preventDefault();
    if (k === 'Escape') {
      if (help) setHelp(false);
      else if (retry) setRetry(null);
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
        setAutoplay((v) => !v);
        break;
      case 'r':
      case 'R':
        if (review) {
          if (retry) setRetry(null);
          else startRetry();
        }
        break;
      case 'n':
      case 'N':
        if (nextKey !== undefined) go(nextKey);
        break;
      case 'p':
      case 'P':
        if (prevKey !== undefined) go(prevKey);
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
      <div className="flex items-center justify-between px-0.5 py-1.5">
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

  const tabs: { k: Tab; label: string }[] = [
    { k: 'review', label: 'Review' },
    { k: 'analysis', label: 'Engine' },
    { k: 'explorer', label: 'Explorer' },
    { k: 'share', label: 'Share' },
  ];

  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3.5">
            <h1 className="text-xl font-bold tracking-tight">
              {game.white} vs {game.black}
            </h1>
            {game.myResult && (
              <Badge variant={game.myResult}>
                {game.myResult === 'win' ? 'You won' : game.myResult === 'loss' ? 'You lost' : 'Draw'}
              </Badge>
            )}
          </div>
          <p className="mt-0.75 text-muted-foreground">
            <span className="eco">{game.opening.eco || '—'}</span>
            {game.opening.name} · {game.result} · {game.timeControl} · {PLATFORM_LABEL[game.platform]} ·{' '}
            {new Date(game.playedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setHelp(true)}>
            <Icon name="keyboard" />
            Shortcuts
          </Button>
          <Button asChild variant="outline">
            <Link to="/games">
              <Icon name="back" />
              All games
            </Link>
          </Button>
        </div>
      </div>

      <div className={`review${retry ? ' retrying' : ''}`}>
        <div className="boardcol">
          {playerBar(topColor)}
          <div className="boardwrap">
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
                  retry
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
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 @max-[500px]:flex-nowrap @max-[500px]:gap-1">
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => select(ROOT)}
              disabled={!!retry || node.id === ROOT}
              aria-label="First move"
              title="Start (Home)"
            >
              <Icon name="first" />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => node.parent && select(node.parent)}
              disabled={!!retry || !node.parent}
              aria-label="Previous move"
              title="Previous (←)"
            >
              <Icon name="prev" />
            </Button>
            <Button
              className={CTL_BTN}
              variant={autoplay ? 'default' : 'outline'}
              onClick={() => setAutoplay((v) => !v)}
              disabled={!!retry}
              aria-label="Autoplay"
              title="Autoplay (A)"
            >
              <Icon name={autoplay ? 'pause' : 'play'} />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => node.children[0] && select(node.children[0])}
              disabled={!!retry || !node.children[0]}
              aria-label="Next move"
              title="Next (→)"
            >
              <Icon name="next" />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => select(lineEnd(t, node.id))}
              disabled={!!retry || !node.children[0]}
              aria-label="Last move"
              title="End"
            >
              <Icon name="last" />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => setFlipped((v) => !v)}
              aria-label="Flip board"
              title="Flip board (F)"
            >
              <Icon name="flip" />
            </Button>
            <Button
              className={CTL_BTN}
              variant={liveOn ? 'default' : 'outline'}
              onClick={() => setLiveOn((v) => !v)}
              title="Live engine (L)"
              aria-label="Live engine"
            >
              <Icon name="cpu" />
              <span className="@max-[500px]:hidden">Engine</span>
            </Button>
            <details className="relative @max-[500px]:min-w-0 @max-[500px]:flex-1">
              <summary
                aria-label="Board options"
                title="Board options"
                className="flex h-9 cursor-pointer list-none items-center rounded-lg border border-border bg-card px-3 font-medium @max-[500px]:min-w-0 @max-[500px]:justify-center @max-[500px]:px-0 [&::-webkit-details-marker]:hidden"
              >
                <Icon name="sliders" />
                <span className="@max-[500px]:hidden">&nbsp;Options</span>
              </summary>
              <div className="absolute right-0 bottom-[115%] z-5 grid min-w-57.5 gap-2 rounded-xl border border-border bg-card p-3 text-xs shadow-pop">
                <label>
                  <Checkbox checked={ui.arrows} onCheckedChange={(v) => setUi({ arrows: v === true })} /> Best-move
                  arrows
                </label>
                <label>
                  <Checkbox checked={ui.badges} onCheckedChange={(v) => setUi({ badges: v === true })} /> Move badges
                </label>
                <label>
                  <Checkbox checked={ui.evalBar} onCheckedChange={(v) => setUi({ evalBar: v === true })} /> Evaluation
                  bar
                </label>
                <label>
                  <Checkbox checked={ui.sounds} onCheckedChange={(v) => setUi({ sounds: v === true })} /> Sounds
                </label>
                <label>
                  <Checkbox checked={ui.compactMoves} onCheckedChange={(v) => setUi({ compactMoves: v === true })} />{' '}
                  Compact move list
                </label>
                <label>
                  Autoplay speed{' '}
                  <Select value={String(ui.autoplayMs)} onValueChange={(v) => setUi({ autoplayMs: Number(v) })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[500, 800, 1200, 2000, 3000].map((ms) => (
                        <SelectItem key={ms} value={String(ms)}>
                          {ms / 1000}s
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
                {Object.values(shapes).some((s) => s.length) && (
                  <Button variant="link" onClick={() => setShapes({})}>
                    Clear all drawings
                  </Button>
                )}
              </div>
            </details>
          </div>
          {(review || clocks) && (
            <div className={cn('mt-3.5 border-t border-border pt-3', retry && 'max-[760px]:hidden')}>
              <div className="mb-2 flex items-center justify-between gap-2">
                {review && clocks ? (
                  <Tabs value={graph} onValueChange={(v) => setGraph(v as typeof graph)} className="block gap-0">
                    <TabsList small aria-label="Game graph">
                      <TabsTrigger value="eval">Evaluation</TabsTrigger>
                      <TabsTrigger value="time">Move times</TabsTrigger>
                    </TabsList>
                  </Tabs>
                ) : (
                  <h2 className="m-0 text-sm">{review ? 'Evaluation' : 'Move times'}</h2>
                )}
              </div>
              {review && (graph === 'eval' || !clocks) ? (
                <EvalGraph
                  whiteWin={review.whiteWin}
                  moves={review.moves}
                  current={mainPly}
                  onSelect={go}
                  phases={phases}
                />
              ) : (
                clocks && (
                  <MoveTimeChart
                    spent={clocks.spent}
                    sans={game.moves}
                    moves={review?.moves}
                    current={mainPly}
                    onSelect={go}
                  />
                )
              )}
            </div>
          )}
        </div>

        <div className="sidecol">
          {inBulk && (
            <Card>
              {bulkActive ? (
                <>
                  <p className="m-0 mb-1.5 text-sm text-muted-foreground">Bulk review is analysing this game…</p>
                  <progress value={bulkActive[0]} max={bulkActive[1]} className="w-full" />
                  <p className="text-sm text-muted-foreground">
                    Position {bulkActive[0]} of {bulkActive[1]} · whole run {Math.round(bulkProgress(bulk) * 100)}%
                  </p>
                </>
              ) : (
                <p className="m-0 text-sm text-muted-foreground">
                  Queued for bulk review (#{bulkPos + 1} of {bulk.queue.length}). The review appears here when it's
                  done.
                </p>
              )}
            </Card>
          )}
          {!inBulk && (askSetup || busy || outdated || notice || error) && (
            <Card>
              {review && stored && (
                <p className="m-0 mb-1.5 text-sm text-muted-foreground">
                  Reviewed with {ENGINES[stored.engine as EngineId]?.label ?? stored.engine}, depth {stored.depth}
                  {' · '}
                  <Button variant="link" onClick={() => setShowSetup((s) => !s)} disabled={busy}>
                    Re-run
                  </Button>
                </p>
              )}
              {outdated && !askSetup && (
                <p className="text-sm text-muted-foreground">
                  This review was made by an older version and has short engine lines.{' '}
                  <Button variant="link" onClick={() => setShowSetup(true)}>
                    Re-run it
                  </Button>{' '}
                  for full best-move lines.
                </p>
              )}
              {askSetup && (
                <div className={cn('grid gap-2.5', review && 'mt-2')}>
                  {!review && (
                    <p className="text-sm text-muted-foreground">
                      Analyse this game with Stockfish 19, entirely on your device. Nothing is uploaded.
                    </p>
                  )}
                  <EnginePicker value={prefs.engine} onChange={setEngine} disabled={busy} />
                  <label className="flex flex-nowrap items-start gap-2.5">
                    Depth
                    <Select
                      value={String(prefs.depth)}
                      disabled={busy}
                      onValueChange={(v) => updatePrefs({ ...prefs, depth: Number(v) })}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {DEPTHS.map((d) => (
                          <SelectItem key={d} value={String(d)}>
                            {d}
                            {d === 16 ? ' (balanced)' : d <= 12 ? ' (fast)' : d >= 20 ? ' (slow)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </label>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button onClick={() => void start()} disabled={busy}>
                      {review ? 'Run review again' : 'Start review'}
                    </Button>
                    {busy && (
                      <Button variant="outline" onClick={() => abortRef.current?.abort()}>
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {busy && (
                <div className="mt-2">
                  <progress
                    value={status === 'loading' ? undefined : progress[0]}
                    max={progress[1]}
                    className="w-full"
                  />
                  <p className="text-sm text-muted-foreground">
                    {status === 'loading'
                      ? 'Loading engine…'
                      : `Analysing position ${progress[0]} of ${progress[1]} (${pct}%)`}
                  </p>
                </div>
              )}
              {notice && <p className="mt-2 text-sm text-muted-foreground">{notice}</p>}
              {error && <p className="mt-2 text-destructive">{error}</p>}
            </Card>
          )}

          {retry && (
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
          )}

          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)} className="block gap-0">
            <TabsList>
              {tabs.map((x) => (
                <TabsTrigger key={x.k} value={x.k}>
                  {x.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {tab === 'review' &&
            (review ? (
              <>
                <MoveCard
                  node={node}
                  review={review}
                  openingName={game.opening.name}
                  orientation={orientation}
                  onLine={addLineAt}
                  onPlayThrough={playThrough}
                  onRetry={(p) => startRetry(p)}
                  canRetry={(p) => ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(review.moves[p - 1]?.cls)}
                  onMainline={() => go(mainPly)}
                  prevKey={prevKey}
                  nextKey={nextKey}
                  onGo={go}
                />
                {!retry && retryCandidates.length > 0 && (
                  <Button onClick={() => startRetry()}>
                    <Icon name="retry" />
                    Learn from your mistakes ({retryCandidates.length})
                  </Button>
                )}
                <SummaryPanel
                  review={review}
                  names={
                    retryColor
                      ? { w: retryColor === 'w' ? 'You' : 'Opponent', b: retryColor === 'b' ? 'You' : 'Opponent' }
                      : names
                  }
                  elos={{ w: game.whiteElo, b: game.blackElo }}
                  phases={phases}
                  currentPly={mainPly}
                  onGo={go}
                />
              </>
            ) : (
              <Card>
                <p className="text-sm text-muted-foreground">
                  Run the review to see move classifications, best moves and lines. The engine and explorer tabs work
                  without it.
                </p>
              </Card>
            ))}
          {tab === 'analysis' && (
            <EnginePanel
              live={{ ...live, lines: live.lines.slice(0, ui.liveLines) }}
              enabled={liveOn}
              onToggle={() => setLiveOn((v) => !v)}
              multipv={ui.liveLines}
              onMultipv={(n) => setUi({ liveLines: n })}
              threat={threat}
              onThreat={() => setThreat((v) => !v)}
              fen={node.fen}
              searchFen={searchFen}
              orientation={orientation}
              onLine={(ucis) => addLineAt(node.id, ucis)}
              tablebase={ui.tablebase}
              onEnableTablebase={() => setUi({ tablebase: true })}
            />
          )}
          {tab === 'explorer' && (
            <ExplorerPanel
              fen={node.fen}
              sans={sans}
              myColor={game.myColor}
              enabled={ui.explorer}
              token={ui.lichessToken}
              onEnable={() => setUi({ explorer: true })}
              onMove={(uci) => addLineAt(node.id, [uci])}
            />
          )}
          {tab === 'share' && (
            <ExportMenu
              fen={node.fen}
              buildPgn={buildPgn}
              gameUrl={game.url}
              fileName={`${game.white}-vs-${game.black}-${game.playedAt.slice(0, 10)}-review.pgn`.replace(
                /[^\w.-]+/g,
                '_',
              )}
            />
          )}

          <Card className="movescard">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <h2 className="m-0">Moves</h2>
              {!node.game && (
                <Button variant="link" onClick={() => go(mainPly)}>
                  Back to game
                </Button>
              )}
            </div>
            <MoveList
              tree={t}
              current={node.id}
              review={review}
              clocks={clocks}
              compact={ui.compactMoves}
              onSelect={select}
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
          </Card>
        </div>
      </div>

      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
    </>
  );
}
