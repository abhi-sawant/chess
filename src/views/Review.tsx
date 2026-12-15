import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import EvalGraph from '../charts/EvalGraph';
import MoveTimeChart from '../charts/MoveTimeChart';
import { db, type Shape } from '../db/schema';
import { createEngine } from '../engine/createEngine';
import { ENGINES, type EngineId } from '../engine/engines';
import { DEPTHS, loadPrefs, savePrefs, type ReviewPrefs } from '../engine/prefs';
import type { UciEngine } from '../engine/uci';
import { AbortError, analyzeGame, gameFens } from '../review/analyzeGame';
import Board, { type BoardArrow } from '../review/Board';
import { buildReview } from '../review/buildReview';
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
import { makeStoredReview, REVIEW_MULTIPV, REVIEW_VERSION, type Cls, type MoveReview } from '../review/types';
import { useUiPrefs } from '../review/uiPrefs';
import { useLiveEngine } from '../review/useLiveEngine';
import { formatScore, moverPct, winPct } from '../review/winProbability';
import EnginePanel from '../review/ui/EnginePanel';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import ExportMenu from '../review/ui/ExportMenu';
import MoveCard from '../review/ui/MoveCard';
import MoveList from '../review/ui/MoveList';
import RetryPanel, { type RetryState } from '../review/ui/RetryPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import Icon from '../ui/Icon';
import SummaryPanel from '../review/ui/SummaryPanel';
import { soundForSan, useSounds } from '../review/ui/useSounds';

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
  const lastBarRef = useRef(50);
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
  const barEngine = !liveOn && ui.evalBar && !hasStoredEval;
  const searchFen = node ? (threat && liveOn ? nullMoveFen(node.fen) : node.fen) : null;
  const live = useLiveEngine((liveOn || barEngine) && !retry, searchFen, liveOn ? ui.liveLines : 1, prefs.engine);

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
      let san = uci;
      let after = '';
      let mate = false;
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
    if (liveOn && !threat && live.fen === node.fen && live.lines[0]?.pv[0]) return live.lines[0].pv[0];
    if (node.game && review && node.ply < review.moves.length) return review.moves[node.ply].bestUci;
    return undefined;
  };

  // ----- keyboard
  const keyPlies = review ? review.moves.filter((m) => KEY_MOMENTS.has(m.cls)).map((m) => m.ply) : [];
  const prevKey = [...keyPlies].reverse().find((p) => p < mainPly);
  const nextKey = keyPlies.find((p) => p > mainPly);

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keyRef.current = (e: KeyboardEvent) => {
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
  };
  useEffect(() => {
    const fn = (e: KeyboardEvent) => keyRef.current(e);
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
    let engine: UciEngine | undefined;
    try {
      const created = await createEngine(prefs.engine);
      engine = created.engine;
      if (created.notice) setNotice(created.notice);
      if (ctrl.signal.aborted) throw new AbortError();
      setStatus('running');
      setProgress([0, game.moves.length + 1]);
      const plies = await analyzeGame(game, engine, {
        depth: prefs.depth,
        multipv: REVIEW_MULTIPV,
        signal: ctrl.signal,
        onProgress: (d, tot) => setProgress([d, tot]),
      });
      await db.reviews.put(makeStoredReview(game.id, plies, created.used, prefs.depth));
      setShowSetup(false);
    } catch (e) {
      if (!(e instanceof AbortError)) setError((e as Error).message || 'Review failed');
    } finally {
      engine?.terminate();
      abortRef.current = null;
      setStatus('idle');
    }
  }

  if (game === undefined || (game && !t)) return <p className="muted">Loading…</p>;
  if (game === null || !t || !node) {
    return (
      <div className="card empty">
        <p className="muted">
          Game not found. <Link to="/games">Back to games</Link>
        </p>
      </div>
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
      arrows.push({ from: retryMove.bestUci.slice(0, 2), to: retryMove.bestUci.slice(2, 4), color: '#15781b' });
    }
  } else {
    if (ui.arrows && cur?.bestUci && cur.bestUci !== cur.uci) {
      arrows.push({ from: cur.bestUci.slice(0, 2), to: cur.bestUci.slice(2, 4), color: '#15781b', opacity: 0.75 });
    }
    if (liveOn && searchFen && live.fen === searchFen) {
      live.lines.forEach((l, i) => {
        if (!l.pv[0]) return;
        arrows.push({
          from: l.pv[0].slice(0, 2),
          to: l.pv[0].slice(2, 4),
          color: threat ? '#882020' : '#003088',
          width: Math.max(6, 15 - i * 4),
          opacity: i === 0 ? 0.75 : 0.45,
        });
      });
    }
    if (ui.badges && cur) badge = { square: cur.uci.slice(2, 4), cls: cur.cls };
  }

  // ----- evaluation
  const liveTop = (liveOn || barEngine) && !(liveOn && threat) && live.fen === node.fen ? live.lines[0] : undefined;
  const scoreNow = retry
    ? undefined
    : liveTop
      ? { cp: liveTop.cp, mate: liveTop.mate }
      : node.game && review
        ? review.scores[node.ply]
        : undefined;
  const whiteWinRaw = retry
    ? 50
    : liveTop
      ? winPct(liveTop)
      : node.game && review
        ? review.whiteWin[node.ply]
        : undefined;
  // while the engine is still starting on a new position, hold the bar where it was instead of snapping to 50%
  if (whiteWinRaw !== undefined) lastBarRef.current = whiteWinRaw;
  const evalBarWhite = Math.max(0, Math.min(100, whiteWinRaw ?? lastBarRef.current));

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
      <div className="pbar">
        <span className="row" style={{ gap: 8 }}>
          <i className="sq" style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }} />
          <strong>{names[c]}</strong>
          <span className="muted">{(c === 'w' ? game.whiteElo : game.blackElo) ?? ''}</span>
          <span className="caps" title="Captured pieces">
            {caps.map((p, i) => (
              <span key={i}>{GLYPH[p]}</span>
            ))}
            {adv > 0 && <span className="muted"> +{adv}</span>}
          </span>
        </span>
        {clk !== undefined && <span className={`clock${toMove ? ' on' : ''}`}>{formatClock(clk)}</span>}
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
      <div className="pagehead">
        <div>
          <div className="gamehead">
            <h1 className="players">
              {game.white} vs {game.black}
            </h1>
            {game.myResult && (
              <span className={`pill ${game.myResult}`}>
                {game.myResult === 'win' ? 'You won' : game.myResult === 'loss' ? 'You lost' : 'Draw'}
              </span>
            )}
          </div>
          <p className="sub">
            <span className="eco">{game.opening.eco || '—'}</span>
            {game.opening.name} · {game.result} · {game.timeControl} ·{' '}
            {new Date(game.playedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
          </p>
        </div>
        <div className="actions">
          <button onClick={() => setHelp(true)}>
            <Icon name="keyboard" />
            Shortcuts
          </button>
          <Link className="btnlink" to="/games">
            <Icon name="back" />
            All games
          </Link>
        </div>
      </div>

      <div className={`review${retry ? ' retrying' : ''}`}>
        <div className="boardcol">
          {playerBar(topColor)}
          <div className="boardwrap">
            {ui.evalBar && (
              <div
                className="evalbar"
                title={
                  scoreNow
                    ? `Evaluation ${formatScore(scoreNow)}`
                    : 'Run the review or turn on the engine to see evaluations'
                }
                style={{ flexDirection: orientation === 'black' ? 'column' : 'column-reverse' }}
              >
                <div style={{ height: `${evalBarWhite}%`, background: '#f4f4f4', transition: 'height .25s' }} />
                <div style={{ flex: 1, background: '#2b2b2b' }} />
                <span className="evaltxt" style={{ [orientation === 'black' ? 'top' : 'bottom']: 4, color: '#555' }}>
                  {scoreNow ? formatScore(scoreNow) : ''}
                </span>
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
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
          <div className="row controls">
            <button
              onClick={() => select(ROOT)}
              disabled={!!retry || node.id === ROOT}
              aria-label="First move"
              title="Start (Home)"
            >
              <Icon name="first" />
            </button>
            <button
              onClick={() => node.parent && select(node.parent)}
              disabled={!!retry || !node.parent}
              aria-label="Previous move"
              title="Previous (←)"
            >
              <Icon name="prev" />
            </button>
            <button
              className={autoplay ? 'primary' : ''}
              onClick={() => setAutoplay((v) => !v)}
              disabled={!!retry}
              aria-label="Autoplay"
              title="Autoplay (A)"
            >
              <Icon name={autoplay ? 'pause' : 'play'} />
            </button>
            <button
              onClick={() => node.children[0] && select(node.children[0])}
              disabled={!!retry || !node.children[0]}
              aria-label="Next move"
              title="Next (→)"
            >
              <Icon name="next" />
            </button>
            <button
              onClick={() => select(lineEnd(t, node.id))}
              disabled={!!retry || !node.children[0]}
              aria-label="Last move"
              title="End"
            >
              <Icon name="last" />
            </button>
            <button onClick={() => setFlipped((v) => !v)} aria-label="Flip board" title="Flip board (F)">
              <Icon name="flip" />
            </button>
            <button
              className={liveOn ? 'primary' : ''}
              onClick={() => setLiveOn((v) => !v)}
              title="Live engine (L)"
              aria-label="Live engine"
            >
              <Icon name="cpu" />
              <span className="ctl-lbl">Engine</span>
            </button>
            <details className="boardopts">
              <summary aria-label="Board options" title="Board options">
                <Icon name="sliders" />
                <span className="ctl-lbl">&nbsp;Options</span>
              </summary>
              <div className="opts">
                <label>
                  <input type="checkbox" checked={ui.arrows} onChange={(e) => setUi({ arrows: e.target.checked })} />{' '}
                  Best-move arrows
                </label>
                <label>
                  <input type="checkbox" checked={ui.badges} onChange={(e) => setUi({ badges: e.target.checked })} />{' '}
                  Move badges
                </label>
                <label>
                  <input type="checkbox" checked={ui.evalBar} onChange={(e) => setUi({ evalBar: e.target.checked })} />{' '}
                  Evaluation bar
                </label>
                <label>
                  <input type="checkbox" checked={ui.sounds} onChange={(e) => setUi({ sounds: e.target.checked })} />{' '}
                  Sounds
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={ui.compactMoves}
                    onChange={(e) => setUi({ compactMoves: e.target.checked })}
                  />{' '}
                  Compact move list
                </label>
                <label>
                  Autoplay speed{' '}
                  <select value={ui.autoplayMs} onChange={(e) => setUi({ autoplayMs: Number(e.target.value) })}>
                    {[500, 800, 1200, 2000, 3000].map((ms) => (
                      <option key={ms} value={ms}>
                        {ms / 1000}s
                      </option>
                    ))}
                  </select>
                </label>
                {Object.values(shapes).some((s) => s.length) && (
                  <button className="link" onClick={() => setShapes({})}>
                    Clear all drawings
                  </button>
                )}
              </div>
            </details>
          </div>
          {(review || clocks) && (
            <div className="boardgraphs">
              <div className="head">
                {review && clocks ? (
                  <div className="tabs small" role="tablist" aria-label="Game graph">
                    <button
                      role="tab"
                      aria-selected={graph === 'eval'}
                      className={graph === 'eval' ? 'on' : ''}
                      onClick={() => setGraph('eval')}
                    >
                      Evaluation
                    </button>
                    <button
                      role="tab"
                      aria-selected={graph === 'time'}
                      className={graph === 'time' ? 'on' : ''}
                      onClick={() => setGraph('time')}
                    >
                      Move times
                    </button>
                  </div>
                ) : (
                  <h2>{review ? 'Evaluation' : 'Move times'}</h2>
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
            <section className="card">
              {bulkActive ? (
                <>
                  <p className="muted" style={{ margin: '0 0 6px' }}>
                    Bulk review is analysing this game…
                  </p>
                  <progress value={bulkActive[0]} max={bulkActive[1]} style={{ width: '100%' }} />
                  <p className="muted">
                    Position {bulkActive[0]} of {bulkActive[1]} · whole run {Math.round(bulkProgress(bulk) * 100)}%
                  </p>
                </>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  Queued for bulk review (#{bulkPos + 1} of {bulk.queue.length}). The review appears here when it's
                  done.
                </p>
              )}
            </section>
          )}
          {!inBulk && (askSetup || busy || outdated || notice || error) && (
            <section className="card">
              {review && stored && (
                <p className="muted" style={{ margin: '0 0 6px' }}>
                  Reviewed with {ENGINES[stored.engine as EngineId]?.label ?? stored.engine}, depth {stored.depth}
                  {' · '}
                  <button className="link" onClick={() => setShowSetup((s) => !s)} disabled={busy}>
                    Re-run
                  </button>
                </p>
              )}
              {outdated && !askSetup && (
                <p className="muted">
                  This review was made by an older version and has short engine lines.{' '}
                  <button className="link" onClick={() => setShowSetup(true)}>
                    Re-run it
                  </button>{' '}
                  for full best-move lines.
                </p>
              )}
              {askSetup && (
                <div style={{ display: 'grid', gap: 10, marginTop: review ? 8 : 0 }}>
                  {!review && (
                    <p className="muted">
                      Analyse this game with Stockfish 19, entirely on your device. Nothing is uploaded.
                    </p>
                  )}
                  <EnginePicker value={prefs.engine} onChange={setEngine} disabled={busy} />
                  <label className="row">
                    Depth
                    <select
                      value={prefs.depth}
                      disabled={busy}
                      onChange={(e) => updatePrefs({ ...prefs, depth: Number(e.target.value) })}
                    >
                      {DEPTHS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                          {d === 16 ? ' (balanced)' : d <= 12 ? ' (fast)' : d >= 20 ? ' (slow)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="row">
                    <button className="primary" onClick={() => void start()} disabled={busy}>
                      {review ? 'Run review again' : 'Start review'}
                    </button>
                    {busy && <button onClick={() => abortRef.current?.abort()}>Cancel</button>}
                  </div>
                </div>
              )}
              {busy && (
                <div style={{ marginTop: 8 }}>
                  <progress
                    value={status === 'loading' ? undefined : progress[0]}
                    max={progress[1]}
                    style={{ width: '100%' }}
                  />
                  <p className="muted">
                    {status === 'loading'
                      ? 'Loading engine…'
                      : `Analysing position ${progress[0]} of ${progress[1]} (${pct}%)`}
                  </p>
                </div>
              )}
              {notice && (
                <p className="muted" style={{ marginTop: 8 }}>
                  {notice}
                </p>
              )}
              {error && (
                <p className="bad" style={{ marginTop: 8 }}>
                  {error}
                </p>
              )}
            </section>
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

          <div className="tabs">
            {tabs.map((x) => (
              <button key={x.k} className={tab === x.k ? 'on' : ''} onClick={() => setTab(x.k)}>
                {x.label}
              </button>
            ))}
          </div>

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
                  <button className="primary" onClick={() => startRetry()}>
                    <Icon name="retry" />
                    Learn from your mistakes ({retryCandidates.length})
                  </button>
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
              <section className="card">
                <p className="muted">
                  Run the review to see move classifications, best moves and lines. The engine and explorer tabs work
                  without it.
                </p>
              </section>
            ))}
          {tab === 'analysis' && (
            <EnginePanel
              live={live}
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

          <section className="card movescard">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Moves</h2>
              {!node.game && (
                <button className="link" onClick={() => go(mainPly)}>
                  Back to game
                </button>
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
          </section>
        </div>
      </div>

      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
    </>
  );
}
