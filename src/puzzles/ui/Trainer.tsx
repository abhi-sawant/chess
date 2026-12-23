import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Chip } from '@/components/ui/chip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tile } from '@/components/ui/tile';
import { Chess } from 'chess.js';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { loadPrefs } from '../../engine/prefs';
import { ARROW, engineArrows } from '../../review/arrows';
import Board, { type BoardArrow } from '../../review/Board';
import StepControls from '../../review/ui/StepControls';
import TypedMove from '../../review/ui/TypedMove';
import { useLiveEngine } from '../../review/useLiveEngine';
import { formatScore } from '../../review/winProbability';
import { soundForSan, useSounds } from '../../review/ui/useSounds';
import Icon from '../../ui/Icon';
import { requestById, requestPuzzle } from '../client';
import { provisional } from '../glicko';
import { APART, MY_PUZZLE_GAMES, fitsMine, pickMine, type MineFilter } from '../mine';
import { retryMyPuzzles, useMyPuzzles } from '../myPuzzles';
import { DIFFICULTIES, difficultyOffset, usePuzzlePrefs, type Difficulty } from '../prefs';
import { expectedMove, finishedState, playReply, solutionFens, type MoveResult, type SolveState } from '../solve';
import { puzzleStore, recordSolve, usePuzzleProfile, useTriedMine } from '../store';
import { angleLabel, openingName, themeInfo } from '../themes';
import type { Angle, Puzzle, PuzzleAttempt, PuzzleMode } from '../types';
import { useFlash, usePuzzleMeta, useSolver } from './hooks';
import { NotInstalled } from './common';
import { PUZZLE_BOARD, PUZZLE_GRID, PUZZLE_PANEL } from './layout';
import { LoadingBoard, SolveSkeleton } from './Loading';

const RED = '#c4493b';
const GREEN = '#2f8f5b';
const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
/** A puzzle fetched ahead is still used if the target rating moved less than this since. */
const AHEAD_TOLERANCE = 100;
const MINE_FAILED = { text: "Couldn't read the puzzles from your games.", retry: true };
const AUTOPLAY_MS = 1000;

/** A puzzle of this session, with where it was left, so Previous and Next puzzle can return to it. */
interface Visit {
  puzzle: Puzzle;
  state?: SolveState;
  last?: MoveResult;
  hinted: boolean;
  view: number | null;
  done?: PuzzleAttempt;
  recorded: boolean;
  vote?: 1 | -1;
  ms: number;
  /** opened as solved or missed, from a try before this page view */
  earlier?: boolean;
}
/** The puzzle is copied, so serving the same one again still starts it over. */
const firstVisit = (p: Puzzle): Visit => ({ puzzle: { ...p }, hinted: false, view: null, recorded: false, ms: 0 });
/** A puzzle that was tried before, opened with its result. */
const earlierVisit = (p: Puzzle, a: PuzzleAttempt): Visit => ({
  ...firstVisit(p),
  state: finishedState(p, !a.solved),
  hinted: a.hinted,
  done: a,
  recorded: true,
  vote: a.vote,
  ms: a.ms,
  earlier: true,
});

interface Props {
  angle: Angle;
  /** a single fixed puzzle (replay, daily, deep link) */
  fixed?: Puzzle;
  fixedMode?: PuzzleMode;
  /** the daily puzzle's first try today: it opens with that result, and playing it again doesn't count */
  tried?: PuzzleAttempt;
  /** play these in order, then go back to `back` (the missed puzzles of a run). Must be stable. */
  queue?: { items: { id: string; rating: number }[]; back: { to: string; label: string } };
}

export default function Trainer({ angle, fixed, fixedMode, tried, queue }: Props) {
  const isMine = angle === 'mine';
  const meta = usePuzzleMeta();
  const { puzzles: allMine, failed: mineFailed } = useMyPuzzles(isMine && !fixed);
  const triedMine = useTriedMine();
  const profile = usePuzzleProfile();
  const [prefs, setPrefs] = usePuzzlePrefs();
  const navigate = useNavigate();
  const { mineKind, minePhase } = prefs;
  const mine = useMemo(
    () => allMine?.filter((p) => fitsMine(p, { kind: mineKind, phase: minePhase })),
    [allMine, mineKind, minePhase],
  );

  const [visit, setVisit] = useState<Visit | undefined>(
    () => fixed && (tried ? earlierVisit(fixed, tried) : firstVisit(fixed)),
  );
  const puzzle = visit?.puzzle;
  const [past, setPast] = useState<Visit[]>([]);
  /** puzzles to return to with Next, after going back */
  const [future, setFuture] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ text: string; retry: boolean }>();
  const [done, setDone] = useState<PuzzleAttempt>();
  const [last, setLast] = useState<MoveResult>();
  const [hint, setHint] = useState(0);
  /** a hint or the solution was used on this puzzle, so it does not count as solved */
  const [hinted, setHinted] = useState(false);
  /** the move of the line being looked at; null follows the puzzle */
  const [view, setView] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [flipped, setFlipped] = useState(false);
  /** after the puzzle: moves played off the solution line. `base` is the line index they branch from. */
  const [explore, setExplore] = useState<{ base: number; moves: LineMove[] }>();
  const [engineOn, setEngineOn] = useState(false);
  const [vote, setVote] = useState<1 | -1>();
  const playSound = useSounds(prefs.sounds);
  const [flash, showFlash] = useFlash();

  const seen = useRef<Set<string> | null>(null);
  const recorded = useRef<string | null>(null);
  const started = useRef(0);
  /** numbers the requests for a puzzle, so only the latest one is shown */
  const request = useRef(0);
  /** the current puzzle as it stands, for when it is left */
  const snapshot = useRef<() => Visit | undefined>(() => undefined);
  /** the next puzzle, fetched while this one is being solved */
  const ahead = useRef<{ key: string; target: number; puzzle: Promise<Puzzle | undefined> } | null>(null);

  const mode: PuzzleMode = fixedMode ?? (isMine ? 'mine' : prefs.rated ? 'rated' : 'casual');
  const target = Math.round((profile?.rating ?? 1500) + difficultyOffset(prefs.difficulty));

  // ---- choosing the next puzzle
  const color = prefs.color === 'any' ? undefined : prefs.color;
  const pickKey = `${angle}|${prefs.difficulty}|${prefs.color}`;
  const fits = useCallback(
    (a: { key: string; target: number }) => a.key === pickKey && Math.abs(a.target - target) <= AHEAD_TOLERANCE,
    [pickKey, target],
  );
  /** the place in the queue of the next puzzle: after the one on the board, past those that no longer exist */
  const gone = useRef(new Set<string>());
  const shown = new Set([...past, ...future, ...(visit ? [visit] : [])].map((v) => v.puzzle.id));
  const queueLeft = () => queue?.items.filter((q) => !shown.has(q.id) && !gone.current.has(q.id)) ?? [];
  /** `swap`: the puzzle on the board is dropped instead of kept for Previous */
  const next = async (swap = false) => {
    if (fixed) {
      void navigate('/puzzles/train');
      return;
    }
    const leaveFor = (v: Visit) => {
      const left = snapshot.current();
      if (left && !swap) setPast((list) => [...list, left]);
      setVisit(v);
    };
    if (future.length) {
      leaveFor(future[0]);
      setFuture(future.slice(1));
      return;
    }
    if (isMine ? !mine : !meta) return;
    if (queue && !queueLeft().length && visit) {
      void navigate(queue.back.to);
      return;
    }
    const n = ++request.current;
    setError(undefined);
    setLoading(true);
    try {
      const exclude = (seen.current ??= await puzzleStore.seenIds());
      let p: Puzzle | undefined;
      if (queue) {
        for (const q of queueLeft()) {
          p = await requestById(q.id, { ratingHint: q.rating });
          if (p) break;
          gone.current.add(q.id);
        }
      } else if (mine) {
        const recent = [...past, ...(visit ? [visit] : [])].slice(-APART).map((v) => v.puzzle.gameId);
        p = pickMine(mine, { tried: exclude, recent, last: visit?.puzzle.id });
      } else {
        const a = ahead.current;
        ahead.current = null;
        if (a && fits(a)) p = await a.puzzle.catch(() => undefined);
        if (!p || exclude.has(p.id)) p = await requestPuzzle({ angle, target, exclude, color });
      }
      if (n !== request.current) return;
      if (p) leaveFor(firstVisit(p));
      else {
        if (swap) setVisit(undefined);
        setError({
          text: allMine?.length ? 'No puzzles match these filters.' : 'No puzzles left for this selection.',
          retry: false,
        });
      }
    } catch {
      if (n === request.current)
        setError({ text: "Couldn't load a puzzle. Check your connection, then try again.", retry: true });
    } finally {
      if (n === request.current) setLoading(false);
    }
  };

  const previous = () => {
    const left = snapshot.current();
    const back = past[past.length - 1];
    if (!left || !back) return;
    request.current++; // drop a puzzle still on its way
    setLoading(false);
    setError(undefined);
    setPast(past.slice(0, -1));
    setFuture([left, ...future]);
    setVisit(back);
  };

  // Fetch the next puzzle while this one is solved, and again if the result moves the rating far from it.
  // Failures are ignored: `next` then asks again.
  const fetchAhead = useEffectEvent(() => {
    if (!puzzle || !seen.current || (ahead.current && fits(ahead.current))) return;
    const p = requestPuzzle({ angle, target, exclude: new Set(seen.current).add(puzzle.id), color });
    p.catch(() => undefined);
    ahead.current = { key: pickKey, target, puzzle: p };
  });
  useEffect(() => {
    if (!fixed && !isMine && !queue) fetchAhead();
  }, [puzzle, pickKey, target, fixed, isMine, queue]);

  // first puzzle once the inputs are ready; a new one when the angle changes
  const readyKey = fixed
    ? fixed.id
    : `${angle}|${isMine ? allMine !== undefined : Boolean(meta)}|${profile !== undefined}`;
  // An effect event, so a new rating or preference does not swap the puzzle being solved.
  const loadFirst = useEffectEvent(() => {
    if (fixed) {
      setVisit(tried ? earlierVisit(fixed, tried) : firstVisit(fixed));
      return;
    }
    setVisit(undefined);
    if ((isMine ? mine : meta) && profile) void next();
  });
  useEffect(() => {
    loadFirst();
  }, [readyKey]);

  // reset per puzzle, or pick up where it was left
  useEffect(() => {
    recorded.current = visit?.recorded ? visit.puzzle.id : null;
    started.current = visit?.state ? performance.now() - visit.ms : 0;
    setDone(visit?.done);
    setLast(visit?.last);
    setHint(0);
    setHinted(visit?.hinted ?? false);
    setView(visit?.view ?? null);
    setPlaying(false);
    setFlipped(false);
    setExplore(undefined);
    setEngineOn(false);
    setVote(visit?.vote);
  }, [visit]);

  const record = useCallback(
    async (p: Puzzle, solved: boolean, usedHint: boolean) => {
      if (recorded.current === p.id) return;
      recorded.current = p.id;
      seen.current?.add(p.id);
      const a = await recordSolve(p, {
        mode,
        solved,
        hinted: usedHint,
        ms: started.current ? performance.now() - started.current : 0,
      });
      if (recorded.current === p.id) setDone(a);
    },
    [mode],
  );

  const onResult = useCallback(
    (r: MoveResult, s: SolveState) => {
      setLast(r);
      setHint(0);
      if (r === 'wrong') void record(s.puzzle, false, hinted);
      if (r === 'solved') {
        void record(s.puzzle, !s.failed, hinted);
      }
    },
    [record, hinted],
  );

  const solver = useSolver(puzzle, { sounds: prefs.sounds, onResult, resume: visit?.state });
  const st = solver.state;
  useEffect(() => {
    if (st && !started.current) started.current = performance.now();
  }, [st]);

  const finished = st?.status === 'solved';
  const clean = finished && !st.failed && !hinted;
  /** solved on the board, perhaps after a mistake or with a hint, rather than by viewing the solution */
  const played = finished && last === 'solved';
  const linePuzzle = st?.puzzle;
  const solution = useMemo(() => (linePuzzle ? solutionFens(linePuzzle) : []), [linePuzzle]);
  // the solution line, or once finished the line up to a branch the user explores plus that branch
  const line = useMemo(
    () => (explore ? [...solution.slice(0, explore.base + 1), ...explore.moves] : solution),
    [solution, explore],
  );
  // stepping reaches the moves played so far; the whole line once finished
  const lastIdx = st ? (finished ? line.length : st.ply) - 1 : 0;
  const at = view === null ? lastIdx : Math.min(view, lastIdx);

  // New filters: a puzzle that no longer fits makes room for one that does, unless it was started.
  const onFilter = useEffectEvent(() => {
    const started = st && (st.ply > 1 || st.failed || hinted);
    if (isMine && !fixed && mine && (puzzle ? !started && !mine.some((p) => p.id === puzzle.id) : error))
      void next(true);
  });
  useEffect(() => {
    onFilter();
  }, [mineKind, minePhase]);

  useLayoutEffect(() => {
    snapshot.current = () =>
      puzzle && {
        puzzle,
        state: st && playReply(st),
        last,
        hinted,
        view,
        done,
        recorded: recorded.current === puzzle.id,
        vote,
        ms: started.current ? performance.now() - started.current : 0,
      };
  });

  // ---- stepping
  const go = useCallback((i: number) => setView(i >= lastIdx ? null : Math.max(0, i)), [lastIdx]);
  const step = (i: number) => {
    setPlaying(false);
    go(i);
  };
  const toggleAutoplay = () => {
    if (lastIdx < 1) return;
    if (!playing && at >= lastIdx) go(0);
    setPlaying(!playing);
  };
  useEffect(() => {
    if (!playing) return;
    if (at >= lastIdx) {
      setPlaying(false);
      return;
    }
    const h = window.setTimeout(() => go(at + 1), AUTOPLAY_MS);
    return () => window.clearTimeout(h);
  }, [playing, at, lastIdx, go]);

  const doPlay = (uci: string) => {
    if (solver.play(uci) !== 'wrong') return;
    showFlash(uci);
    solver.retry();
  };
  /** Move on the board once the puzzle is over: from the position shown, off the line if it differs. */
  const doExplore = (uci: string) => {
    if (!finished) return;
    const from = line[at]?.fen;
    if (!from) return;
    const c = new Chess(from);
    let m;
    try {
      m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined });
    } catch {
      return;
    }
    playSound(soundForSan(m.san));
    setPlaying(false);
    if (line[at + 1]?.uci === uci) {
      setView(at + 1 >= lastIdx ? null : at + 1);
      return;
    }
    const kept = [...line.slice(0, at + 1), { fen: c.fen(), uci, san: m.san }];
    const base = Math.min(explore?.base ?? at, at);
    setExplore({ base, moves: kept.slice(base + 1) });
    setView(null);
  };
  const doHint = () => {
    setHinted(true);
    setHint((h) => Math.min(2, h + 1));
  };
  /** the daily puzzle again, without counting it */
  const replay = () => puzzle && setVisit({ ...firstVisit(puzzle), done, vote, recorded: true });
  const doSolution = () => {
    setHinted(true);
    if (puzzle) void record(puzzle, false, true);
    // stay at the position to solve (after a reply still on its way): the arrow shows the move
    if (st) setView(st.pending ? st.ply : st.ply - 1);
    setPlaying(false);
    solver.giveUp();
  };

  // ---- board
  const viewing = view !== null || explore ? line[at] : undefined;
  const boardFen = viewing ? viewing.fen : solver.fen;
  const lastUci = viewing ? viewing.uci : st?.last;
  const canPlay = st?.status === 'play' && !st.pending && !viewing;
  /** the puzzle is over: any legal move can be tried */
  const canExplore = finished && Boolean(boardFen) && boardFen !== EMPTY_FEN;
  const live = useLiveEngine(engineOn && finished, engineOn && finished ? boardFen : null, 2, loadPrefs().engine);
  const arrows: BoardArrow[] = [];
  const marks: { square: string; color: string }[] = [];
  const exp = st ? expectedMove(st) : undefined;
  if (canPlay && exp && hint >= 1) marks.push({ square: exp.slice(0, 2), color: GREEN });
  if (canPlay && exp && hint >= 2) arrows.push({ from: exp.slice(0, 2), to: exp.slice(2, 4), color: ARROW.best });
  if (flash && !viewing)
    marks.push({ square: flash.slice(0, 2), color: RED }, { square: flash.slice(2, 4), color: RED });
  const top = live.fen === boardFen ? live.lines[0] : undefined;
  const upcoming = finished && !(explore && at > explore.base) ? line[at + 1]?.uci : undefined;
  if (engineOn && top) arrows.push(...engineArrows(boardFen, live.lines, { max: 1 }));
  else if (upcoming) arrows.push({ from: upcoming.slice(0, 2), to: upcoming.slice(2, 4), color: ARROW.best });

  // keyboard: the same keys as in the review
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!st || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const goOn = finished && !loading && !e.repeat ? () => void next() : undefined;
    // Enter in the empty typed-move field moves on too: the hands are on the keyboard then
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.form && !e.target.value) return goOn?.();
    if ((e.target as HTMLElement).closest?.('input, select, textarea, [role=combobox], [role=listbox], [role=dialog]'))
      return;
    const act = {
      ArrowLeft: () => step(at - 1),
      ArrowRight: () => step(at + 1),
      Home: () => step(0),
      End: () => step(lastIdx),
      a: toggleAutoplay,
      f: () => setFlipped((v) => !v),
      h: !finished && hint < 2 ? doHint : undefined,
      n: goOn,
      // Enter on a button or link presses that instead
      Enter: (e.target as HTMLElement).closest?.('button, a') ? undefined : goOn,
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  if (!isMine && meta === null && !fixed) return <NotInstalled />;
  if (isMine && allMine && !allMine.length) {
    return (
      <Card className="p-0 max-sm:p-0">
        <EmptyState
          title="No puzzles from your games yet"
          className="max-sm:p-4"
          actions={
            <Button asChild>
              <Link to="/games">Go to games</Link>
            </Button>
          }
        >
          Review some games first. Every mistake, miss and blunder you make becomes a puzzle here.
        </EmptyState>
      </Card>
    );
  }

  const solverSide = st?.color ?? (puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w') : 'w');
  const side = solverSide === 'w' ? 'White' : 'Black';
  const failed = isMine && mineFailed && !allMine ? MINE_FAILED : error;
  const tryAgain = () => (isMine && !allMine ? retryMyPuzzles() : void next());
  const delta =
    done?.ratingAfter !== undefined && done.ratingBefore !== undefined
      ? done.ratingAfter - done.ratingBefore
      : undefined;
  const missed = !finished && last === 'wrong';
  const boardProps = {
    fen: puzzle ? boardFen : EMPTY_FEN,
    lastMove: lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : undefined,
    onMove: canPlay ? doPlay : canExplore ? doExplore : undefined,
    movable: canExplore ? ('both' as const) : solverSide,
  };
  const lastOfQueue = queue && !future.length && queue.items.every((q) => shown.has(q.id));
  const nextLabel = fixed
    ? 'More puzzles'
    : error?.retry
      ? 'Try again'
      : lastOfQueue
        ? queue.back.label
        : 'Next puzzle';
  const previousButton = !fixed && (
    <Button variant="outline" onClick={previous} disabled={!past.length}>
      <Icon name="prev" />
      Previous puzzle
    </Button>
  );

  return (
    <div className={PUZZLE_GRID}>
      <Card className={PUZZLE_BOARD}>
        <LoadingBoard
          busy={loading || (!puzzle && !failed)}
          hasPuzzle={Boolean(puzzle)}
          label={
            isMine
              ? 'Collecting puzzles from your games…'
              : profile
                ? `Finding a puzzle near ${target}…`
                : 'Finding a puzzle…'
          }
          slowLabel={isMine ? 'Still going through your games…' : undefined}
        >
          <Board
            {...boardProps}
            orientation={(solverSide === 'w') !== flipped ? 'white' : 'black'}
            marks={marks}
            arrows={arrows}
          />
        </LoadingBoard>
        {/* outside the loader, so the field keeps the focus from one puzzle to the next */}
        <TypedMove {...boardProps} san={line.find((m) => m.uci === lastUci && m.fen === boardFen)?.san} />
        <div className="mt-2 flex justify-center">
          <StepControls
            locked={!st}
            atStart={at <= 0}
            atEnd={at >= lastIdx}
            onFirst={() => step(0)}
            onPrev={() => step(at - 1)}
            onNext={() => step(at + 1)}
            onLast={() => step(lastIdx)}
            autoplay={playing}
            autoplayDisabled={lastIdx < 1}
            onAutoplay={toggleAutoplay}
            onFlip={() => setFlipped((v) => !v)}
          />
        </div>
      </Card>

      <div className={PUZZLE_PANEL}>
        <Card
          className={cn(finished ? (clean ? 'border-ok' : 'border-destructive/60') : missed && 'border-destructive/60')}
        >
          {!puzzle ? (
            failed ? (
              <div role="alert">
                <p className="text-sm text-muted-foreground">{failed.text}</p>
                {failed.retry && (
                  <Button className="mt-3" onClick={tryAgain}>
                    <Icon name="retry" />
                    Try again
                  </Button>
                )}
              </div>
            ) : (
              <SolveSkeleton />
            )
          ) : finished ? (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                <Tile tone={clean ? 'ok' : 'soft'}>
                  <Icon name={clean ? 'check' : 'eye'} />
                </Tile>
                <div>
                  <b>
                    {visit?.earlier
                      ? clean
                        ? 'Solved today'
                        : done?.solved
                          ? 'Solved today with a hint'
                          : 'Missed today'
                      : clean
                        ? 'Success!'
                        : played
                          ? 'Puzzle complete'
                          : 'Solution'}
                  </b>
                  <small>
                    {visit?.earlier
                      ? 'Your first try is the one that counts. A new puzzle comes tomorrow.'
                      : clean
                        ? 'You found the whole line.'
                        : played
                          ? 'You got there, with some help or after a miss.'
                          : 'The arrow shows the next move. Step through the line to see the idea.'}
                  </small>
                </div>
                {delta !== undefined && (
                  <Badge variant={delta >= 0 ? 'win' : 'loss'} className="ml-auto text-sm">
                    {delta >= 0 ? '+' : ''}
                    {delta}
                  </Badge>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button onClick={() => void next()} disabled={loading} title={`${nextLabel} (N or Enter)`}>
                  {nextLabel}
                  {loading ? <Spinner /> : <Icon name="next" />}
                </Button>
                {mode === 'daily' && (
                  <Button variant="outline" onClick={replay}>
                    <Icon name="retry" />
                    Replay
                  </Button>
                )}
                <Button
                  variant="outline"
                  className={engineOn ? 'border-primary bg-accent text-primary' : undefined}
                  onClick={() => setEngineOn((v) => !v)}
                >
                  <Icon name="cpu" />
                  {engineOn ? 'Hide engine' : 'Engine'}
                </Button>
                {previousButton}
              </div>
              {error && (
                <p className="mt-2 text-sm text-muted-foreground" role="alert">
                  {error.text}
                </p>
              )}
              {engineOn && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {live.status === 'error' ? (
                    live.error
                  ) : top ? (
                    <>
                      Stockfish <b className="evalnow">{formatScore({ cp: top.cp, mate: top.mate })}</b> · depth{' '}
                      {top.depth}
                    </>
                  ) : (
                    'Starting engine…'
                  )}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                <Tile tone={missed ? 'danger' : 'soft'}>
                  {missed ? (
                    <Icon name="x" />
                  ) : (
                    <i
                      className={cn(
                        'inline-block size-4 rounded-[3px] border',
                        solverSide === 'b' ? 'border-[#56635c] bg-[#1b1f1d]' : 'border-[#a7b0ab] bg-[#fafafa]',
                      )}
                    />
                  )}
                </Tile>
                <div role="status">
                  <b>
                    {!st
                      ? 'Get ready…'
                      : missed
                        ? "That's not the move"
                        : last === 'correct'
                          ? 'Best move! Keep going…'
                          : 'Your turn'}
                  </b>
                  <small>
                    {viewing
                      ? 'Looking back. Step to the last move to play on.'
                      : missed
                        ? `${done && mode === 'rated' ? 'Puzzle failed. ' : ''}Try another move for ${side}.`
                        : `Find the best move for ${side}.`}
                  </small>
                </div>
              </div>
              {puzzle.from && <FromGame from={puzzle.from} className="mt-2.5" />}
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button variant="outline" onClick={doHint} disabled={!st || hint >= 2} title="Hint (H)">
                  <Icon name="bulb" />
                  {hint ? 'More help' : 'Hint'}
                  {mode === 'rated' && !done && !hinted && (
                    <span className="text-xs font-normal text-muted-foreground">counts as a miss</span>
                  )}
                </Button>
                <Button variant="outline" onClick={doSolution} disabled={!st}>
                  <Icon name="eye" />
                  View solution
                </Button>
                {previousButton}
              </div>
            </>
          )}
          {finished && line.length > 0 && puzzle && (
            <div className="mt-3 border-t border-border pt-2.5 text-sm">
              <MoveRow
                fen={puzzle.fen}
                moves={solution}
                from={0}
                at={explore && at > explore.base ? -1 : at}
                onPick={step}
              />
              {explore && (
                <div className="mt-2 flex items-start gap-2 border-t border-border pt-2">
                  <span className="shrink-0 pt-px text-xs text-muted-foreground">Your line</span>
                  <MoveRow fen={puzzle.fen} moves={explore.moves} from={explore.base + 1} at={at} onPick={step} />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto shrink-0"
                    onClick={() => {
                      const back = explore.base;
                      setExplore(undefined);
                      setView(back >= solution.length - 1 ? null : back);
                    }}
                  >
                    Reset
                  </Button>
                </div>
              )}
              {!explore && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Pick a move, then play on the board to explore from there.
                </p>
              )}
            </div>
          )}
        </Card>

        {finished && puzzle && (
          <PuzzleInfo
            puzzle={puzzle}
            attempt={done}
            vote={vote}
            onVote={(v) => {
              setVote(v);
              if (done?.id) void puzzleStore.setVote(done.id, v);
            }}
          />
        )}

        {queue && (
          <Card className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-sm">
              Puzzle {Math.min(past.length + 1, queue.items.length)} of {queue.items.length}
            </span>
            <Button asChild variant="outline">
              <Link to={queue.back.to}>{queue.back.label}</Link>
            </Button>
          </Card>
        )}

        {!fixed && !queue && (
          <Card>
            <CardHeader>
              <div>
                <h2>{angleLabel(angle)}</h2>
                <p>
                  {mode === 'rated'
                    ? 'Rated'
                    : mode === 'mine'
                      ? 'From your reviewed games, unrated'
                      : 'Casual, unrated'}
                </p>
              </div>
              <Button asChild variant="outline">
                <Link to="/puzzles/themes">Change</Link>
              </Button>
            </CardHeader>
            {isMine && allMine && mine && (
              <MineSettings
                all={allMine}
                shown={mine}
                tried={triedMine}
                filter={{ kind: mineKind, phase: minePhase }}
                onKind={(mineKind) => setPrefs({ mineKind })}
                onPhase={(minePhase) => setPrefs({ minePhase })}
              />
            )}
            {!isMine && (
              <>
                <div className="setting">
                  <div>
                    <b>Your puzzle rating</b>
                    <small>{profile ? `${profile.games} rated puzzles` : ''}</small>
                  </div>
                  <span className="big text-xl leading-[1.1]">
                    {profile ? Math.round(profile.rating) : '—'}
                    {profile && provisional(profile) ? '?' : ''}
                  </span>
                </div>
                <div className="setting">
                  <div>
                    <b>Difficulty</b>
                    <small>Around {target}</small>
                  </div>
                  <Select value={prefs.difficulty} onValueChange={(v) => setPrefs({ difficulty: v as Difficulty })}>
                    <SelectTrigger aria-label="Difficulty">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DIFFICULTIES.map((d) => (
                        <SelectItem key={d.k} value={d.k}>
                          {d.label}
                          {d.offset ? ` (${d.offset > 0 ? '+' : ''}${d.offset})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="setting">
                  <div>
                    <b>Play as</b>
                  </div>
                  <ButtonGroup aria-label="Play as">
                    {(['any', 'w', 'b'] as const).map((c) => (
                      <ButtonGroupItem key={c} active={prefs.color === c} onClick={() => setPrefs({ color: c })}>
                        {c === 'any' ? 'Either' : c === 'w' ? 'White' : 'Black'}
                      </ButtonGroupItem>
                    ))}
                  </ButtonGroup>
                </div>
                <div className="setting">
                  <div>
                    <b>Rated</b>
                    <small>Solved puzzles change your puzzle rating</small>
                  </div>
                  <Checkbox
                    checked={prefs.rated}
                    onCheckedChange={(v) => setPrefs({ rated: v === true })}
                    aria-label="Rated"
                  />
                </div>
              </>
            )}
            <div className="setting">
              <div>
                <b>Sounds</b>
              </div>
              <Checkbox
                checked={prefs.sounds}
                onCheckedChange={(v) => setPrefs({ sounds: v === true })}
                aria-label="Sounds"
              />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

const KINDS: [MineFilter['kind'], string][] = [
  ['all', 'All mistakes'],
  ['blunder', 'Blunders'],
  ['mistake', 'Mistakes'],
  ['miss', 'Missed chances'],
];
const PHASES: [MineFilter['phase'], string][] = [
  ['all', 'Whole game'],
  ['opening', 'Opening'],
  ['middlegame', 'Middlegame'],
  ['endgame', 'Endgame'],
];

/** Progress and filters of the puzzles from your own games. */
function MineSettings({
  all,
  shown,
  tried,
  filter,
  onKind,
  onPhase,
}: {
  all: Puzzle[];
  shown: Puzzle[];
  tried?: Set<string>;
  filter: MineFilter;
  onKind: (k: MineFilter['kind']) => void;
  onPhase: (p: MineFilter['phase']) => void;
}) {
  const done = tried && shown.filter((p) => tried.has(p.id)).length;
  // the review method decides which kinds there are ("miss" is not one of lichess's)
  const kinds = KINDS.filter(([k]) => k === 'all' || k === filter.kind || all.some((p) => p.themes.includes(k)));
  return (
    <>
      <div className="setting">
        <div>
          <b>Progress</b>
          <small>From your newest {MY_PUZZLE_GAMES} reviewed games</small>
        </div>
        <span className="text-sm">
          {done === undefined ? '' : `${done.toLocaleString()} of ${shown.length.toLocaleString()} tried`}
        </span>
      </div>
      <div className="setting">
        <b>Kind</b>
        <Select value={filter.kind} onValueChange={(v) => onKind(v as MineFilter['kind'])}>
          <SelectTrigger aria-label="Kind of mistake">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {kinds.map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="setting">
        <b>Phase</b>
        <Select value={filter.phase} onValueChange={(v) => onPhase(v as MineFilter['phase'])}>
          <SelectTrigger aria-label="Game phase">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PHASES.map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}

/** Where an own-game puzzle comes from: "vs Name, 3 Mar 2026 · you played Qxb7". */
function FromGame({ from, className }: { from: NonNullable<Puzzle['from']>; className?: string }) {
  const at = new Date(from.playedAt);
  return (
    <span className={cn('block text-sm text-muted-foreground', className)}>
      {from.opponent && `vs ${from.opponent}`}
      {!Number.isNaN(at.getTime()) &&
        `${from.opponent ? ', ' : ''}${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`}
      {(from.opponent || !Number.isNaN(at.getTime())) && ' · '}
      you played <b className="font-semibold text-foreground">{from.played}</b>
    </span>
  );
}

type LineMove = { fen: string; uci: string; san: string };

/** A run of line moves; `from` is the index in the whole line of the first one. */
function MoveRow({
  fen,
  moves,
  from,
  at,
  onPick,
}: {
  fen: string;
  moves: LineMove[];
  from: number;
  at: number;
  onPick: (i: number) => void;
}) {
  return (
    <div className="flex flex-wrap gap-0.5">
      {moves.map((m, j) => {
        const i = from + j;
        return (
          <button
            key={i}
            className={cn(
              'inline cursor-pointer rounded-sm border border-transparent bg-transparent px-1 py-0 font-medium hover:border-primary hover:bg-card',
              i === at && 'border-primary bg-card',
              i === 0 && 'text-muted-foreground',
            )}
            onClick={() => onPick(i)}
          >
            {moveNumber(fen, i, j === 0)}
            {m.san}
          </button>
        );
      })}
    </div>
  );
}

/** "1. " / "1... " prefix for the i-th move of the line, or "" mid-move-pair. */
function moveNumber(fen: string, i: number, first = false): string {
  const [, turn, , , , full] = fen.split(' ');
  const startPly = (Number(full) - 1) * 2 + (turn === 'b' ? 1 : 0);
  const ply = startPly + i;
  const n = Math.floor(ply / 2) + 1;
  if (ply % 2 === 0) return `${n}. `;
  return i === 0 || first ? `${n}… ` : '';
}

function PuzzleInfo({
  puzzle,
  attempt,
  vote,
  onVote,
}: {
  puzzle: Puzzle;
  attempt?: PuzzleAttempt;
  vote?: 1 | -1;
  onVote: (v: 1 | -1) => void;
}) {
  const themes = puzzle.themes.filter((t) => t !== 'mine');
  return (
    <Card>
      <CardHeader>
        <div>
          <h2>{puzzle.source === 'mine' ? 'From your game' : `Puzzle ${puzzle.id}`}</h2>
          <p>
            {puzzle.source === 'mine' ? (
              puzzle.from && <FromGame from={puzzle.from} />
            ) : (
              <>
                Rating <b>{puzzle.rating}</b>
                {puzzle.plays > 0 && ` · played ${puzzle.plays.toLocaleString()} times`}
              </>
            )}
          </p>
        </div>
        {puzzle.source === 'lichess' && attempt?.id !== undefined && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className={cn(vote === 1 && 'border-primary bg-accent text-primary')}
              onClick={() => onVote(1)}
              aria-label="Good puzzle"
              title="Good puzzle"
            >
              <Icon name="thumbup" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className={cn(vote === -1 && 'border-primary bg-accent text-primary')}
              onClick={() => onVote(-1)}
              aria-label="Bad puzzle"
              title="Bad puzzle"
            >
              <Icon name="thumbdown" />
            </Button>
          </div>
        )}
      </CardHeader>
      {themes.length > 0 && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          {themes.map((t) =>
            puzzle.source === 'lichess' ? (
              <Chip key={t} asChild>
                <Link to={`/puzzles/train/${t}`} title={themeInfo(t).desc}>
                  {themeInfo(t).name}
                </Link>
              </Chip>
            ) : (
              <Badge key={t} variant="tag">
                {themeInfo(t).name}
              </Badge>
            ),
          )}
        </div>
      )}
      {puzzle.openings[0] && puzzle.source === 'lichess' && (
        <p className="text-sm text-muted-foreground">
          Opening:{' '}
          <Link to={`/puzzles/train/opening:${puzzle.openings[0]}`}>
            {openingName(puzzle.openings[puzzle.openings.length - 1])}
          </Link>
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
        {puzzle.gameUrl && (
          <Button asChild variant="outline">
            <a href={puzzle.gameUrl} target="_blank" rel="noreferrer noopener">
              <Icon name="ext" />
              Source game on lichess
            </a>
          </Button>
        )}
        {puzzle.gameId && (
          <Button asChild variant="outline">
            <Link to={`/game/${puzzle.gameId}/review?ply=${(puzzle.ply ?? 1) - 1}`}>
              <Icon name="review" />
              Open in review
            </Link>
          </Button>
        )}
      </div>
    </Card>
  );
}
