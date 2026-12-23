import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Tile } from '@/components/ui/tile';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { Shape } from '../../db/schema';
import { MARK } from '../../review/arrows';
import Board from '../../review/Board';
import ShortcutHelp from '../../review/ui/ShortcutHelp';
import { keyIsTaken } from '../../review/keys';
import TypedMove from '../../review/ui/TypedMove';
import Icon from '../../ui/Icon';
import { requestPuzzle, requestReady } from '../client';
import { usePuzzlePrefs } from '../prefs';
import {
  RUN_ICON,
  RUNS,
  fmtClock,
  newRun,
  nextComboAt,
  remainingMs,
  resumeRun,
  runPath,
  runReducer,
  toRun,
  type RunEvent,
  type RunState,
} from '../run';
import type { MoveResult, SolveState } from '../solve';
import { puzzleStore, useRuns } from '../store';
import type { Puzzle, PuzzleAttempt, PuzzleMode, PuzzleRun, RunMode } from '../types';
import { NotInstalled, SideKing } from './common';
import { useFlash, usePuzzleMeta, useSolver } from './hooks';
import { PUZZLE_BOARD, PUZZLE_GRID, PUZZLE_PANEL } from './layout';
import { RUN_KEYS } from './keys';
import { LoadingBoard, RetryButton } from './Loading';
import { loadProblem } from './loadProblem';
import { RunPuzzles } from './RunResult';

const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

export type RunKind = 'storm' | 'streak' | 'rush';

const INFO: Record<RunKind, { title: string; blurb: string }> = {
  storm: {
    title: 'Puzzle Storm',
    blurb:
      'Solve as many puzzles as you can in 3 minutes. They get harder as you go. 5, 12, 20 and 30 correct moves in a row add time, then every 10 more. A wrong move costs 10 seconds and moves on.',
  },
  streak: {
    title: 'Puzzle Streak',
    blurb:
      'Puzzles of rising difficulty with no clock. One wrong move ends the streak. You can skip one puzzle per run.',
  },
  rush: {
    title: 'Puzzle Rush',
    blurb:
      'Rising difficulty against the clock (3 or 5 minutes) or with no clock in Survival. Three mistakes and the run is over.',
  },
};

/** Files for the first puzzles are on the device before a run starts; those for the next ones follow meanwhile. */
const READY_FIRST = [0, 5];
const READY_LATER = [10, 15, 20, 25];

const attemptMode = (m: RunMode): PuzzleMode => (m === 'storm' ? 'storm' : m === 'streak' ? 'streak' : 'rush');

export default function RunView({ kind }: { kind: RunKind }) {
  const meta = usePuzzleMeta();
  const [prefs, setPrefs] = usePuzzlePrefs();
  const mode: RunMode = kind === 'rush' ? prefs.rushMode : kind;
  const cfg = RUNS[mode];
  const history = useRuns(mode);
  const navigate = useNavigate();
  const location = useLocation();
  const best = history?.reduce((b, r) => Math.max(b, r.score), 0) ?? 0;
  const unfinished = history?.find((r) => r.open);

  const [phase, setPhase] = useState<'intro' | 'play'>('intro');
  const [run, setRun] = useState<RunState>(() => newRun(mode));
  const runRef = useRef(run);
  const [puzzle, setPuzzle] = useState<Puzzle>();
  const [now, setNow] = useState(() => performance.now());
  const [flash, showFlash] = useFlash(500);
  /** why the run ended early */
  const note = useRef<string>(undefined);
  /** the next puzzle is on its way */
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<unknown>();
  /** drawn by the user on the position with this FEN */
  const [shapes, setShapes] = useState<{ fen: string; list: Shape[] }>();
  const [help, setHelp] = useState(false);

  const idx = useRef(0);
  const used = useRef(new Set<string>());
  const prefetch = useRef(new Map<number, Promise<Puzzle | undefined>>());
  /** when this run started: with the mode, the key it is saved under */
  const runAt = useRef('');
  /** the state last saved, so ending a run doesn't save it a second time */
  const saved = useRef<RunState>(undefined);
  const mounted = useRef(false);
  const shownAt = useRef(0);
  const seen = useRef<Set<string>>(new Set());

  const dispatch = useCallback((e: RunEvent) => {
    runRef.current = runReducer(runRef.current, e);
    setRun(runRef.current);
  }, []);

  /** Saves the run as it stands. Leaving the page at any moment then loses nothing. */
  const save = useCallback((o: { attempt?: PuzzleAttempt; puzzle?: Puzzle; current?: Puzzle } = {}) => {
    const s = runRef.current;
    saved.current = s;
    return puzzleStore.saveRun(toRun(s, runAt.current, performance.now(), o.current), o.attempt, o.puzzle);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchAt = useCallback(
    (i: number) => {
      let p = prefetch.current.get(i);
      if (!p && meta) {
        const exclude = new Set([...seen.current, ...used.current]);
        const requests = prefetch.current;
        p = requestPuzzle({
          angle: 'mix',
          target: cfg.target(i),
          exclude,
          maxMoves: cfg.maxMoves,
          sparing: true,
        }).then((x) => {
          if (x) used.current.add(x.id);
          return x;
        });
        requests.set(i, p);
        p.catch(() => requests.delete(i)); // so it can be asked for again
      }
      return p ?? Promise.resolve(undefined);
    },
    [meta, cfg],
  );

  const show = useCallback(
    async (i: number) => {
      const requests = prefetch.current; // a new run starts a new map
      setFailed(undefined);
      setLoading(true);
      dispatch({ type: 'wait', now: performance.now() }); // the clock doesn't run while a puzzle loads
      let p: Puzzle | undefined;
      try {
        p = await fetchAt(i);
      } catch (e) {
        if (requests === prefetch.current) {
          setFailed(e ?? true);
          setLoading(false);
        }
        return;
      }
      if (requests !== prefetch.current || !mounted.current) return;
      setLoading(false);
      if (runRef.current.over) return;
      if (!p) {
        note.current = 'There were no puzzles left for this run.';
        dispatch({ type: 'end', now: performance.now() });
        return;
      }
      setPuzzle(p);
      dispatch({ type: 'go', now: performance.now() });
      shownAt.current = performance.now();
      // an open run keeps the puzzle on the board, so coming back doesn't swap it for another
      if (i > 0 && !cfg.timeMs) void save({ current: p });
      // a failure shows when that puzzle is needed
      fetchAt(i + 1).catch(() => undefined);
      fetchAt(i + 2).catch(() => undefined);
    },
    [fetchAt, dispatch, save, cfg],
  );

  const advance = useCallback(() => {
    if (runRef.current.over) return;
    idx.current += 1;
    void show(idx.current);
  }, [show]);

  const record = useCallback(
    (p: Puzzle, solved: boolean) => {
      void save({
        attempt: {
          puzzleId: p.id,
          at: new Date().toISOString(),
          mode: attemptMode(mode),
          solved,
          hinted: false,
          ms: Math.round(performance.now() - shownAt.current),
          puzzleRating: p.rating,
          themes: p.themes,
          fen: p.fen,
          firstMove: p.moves[0],
          moves: p.moves.join(' '),
        },
        puzzle: p,
      });
    },
    [mode, save],
  );

  const onResult = useCallback(
    (r: MoveResult, s: SolveState, uci: string) => {
      const t = performance.now();
      const p = s.puzzle;
      if (r === 'correct') dispatch({ type: 'move', now: t });
      else if (r === 'solved') {
        dispatch({ type: 'move', now: t });
        dispatch({ type: 'solved', now: t, id: p.id, rating: p.rating });
        record(p, true);
        window.setTimeout(advance, 150);
      } else {
        const miss = { fen: s.fen, best: p.moves[s.ply], played: uci };
        dispatch({ type: 'wrong', now: t, id: p.id, rating: p.rating, miss });
        record(p, false);
        showFlash(uci);
        window.setTimeout(advance, 450);
      }
    },
    [dispatch, record, advance, showFlash],
  );

  const solver = useSolver(phase === 'play' ? puzzle : undefined, {
    sounds: prefs.sounds,
    setupDelay: 250,
    replyDelay: 220,
    onResult,
  });

  const start = async (resume?: PuzzleRun) => {
    note.current = undefined;
    if (!resume) await puzzleStore.closeOpenRuns(mode);
    seen.current = await puzzleStore.seenIds();
    runRef.current = resume ? resumeRun(resume, performance.now()) : newRun(mode);
    setRun(runRef.current);
    runAt.current = resume?.at ?? new Date().toISOString();
    saved.current = undefined;
    idx.current = runRef.current.puzzles.length;
    used.current = new Set(runRef.current.puzzles.map((p) => p.id));
    prefetch.current = new Map();
    if (resume?.current) {
      used.current.add(resume.current.id);
      prefetch.current.set(idx.current, Promise.resolve(resume.current));
    }
    setPuzzle(undefined);
    setLoading(true);
    setPhase('play');
    const requests = prefetch.current;
    const targets = (ahead: number[]) => ahead.map((n) => cfg.target(idx.current + n));
    dispatch({ type: 'wait', now: performance.now() }); // a resumed run's time doesn't include this
    // a failure shows when the puzzle itself can't be loaded
    await requestReady(targets(READY_FIRST)).catch(() => undefined);
    if (requests !== prefetch.current || !mounted.current || runRef.current.over) return;
    void show(idx.current);
    requestReady(targets(READY_LATER)).catch(() => undefined);
  };

  // "Play again" on a run's own page
  const again = (location.state as { start?: boolean } | null)?.start === true;
  const ready = Boolean(meta && history);
  const startAgain = useEffectEvent(() => {
    if (!again || !ready || phase !== 'intro') return;
    void navigate(location.pathname, { replace: true }); // so a reload or Back doesn't start another
    void start();
  });
  useEffect(() => {
    startAgain();
  }, [again, ready]);

  // ? opens the list of keys, as on the other boards
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (phase === 'play' && e.key === '?' && !keyIsTaken(e)) setHelp(true);
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  // clock
  useEffect(() => {
    if (phase !== 'play') return;
    const h = window.setInterval(() => {
      const t = performance.now();
      setNow(t);
      if (runRef.current.startedAt !== undefined) dispatch({ type: 'tick', now: t });
    }, 100);
    return () => window.clearInterval(h);
  }, [phase, dispatch]);

  // The run is over. The last puzzle's result was saved with it, but a clock running out or End run was not.
  // Its page has an address of its own, so Back returns to it from one of its puzzles.
  const finish = useEffectEvent(async () => {
    if (saved.current !== runRef.current) await save();
    if (!mounted.current) return;
    void navigate(runPath({ mode, at: runAt.current }), { replace: true, state: { note: note.current } });
  });
  useEffect(() => {
    if (phase === 'play' && run.over) void finish();
  }, [run.over, phase]);

  if (meta === null) return <NotInstalled />;
  const info = INFO[kind];

  if (phase === 'intro') {
    return (
      <div className="grid2">
        <Card>
          <div className="flex items-center gap-3">
            <Tile tone="soft">
              <Icon name={RUN_ICON[mode]} />
            </Tile>
            <div>
              <b className="block text-lg font-semibold">{info.title}</b>
              <small className="block text-xs text-muted-foreground">
                {best ? `Unrated, best score ${best}` : 'Unrated'}
              </small>
            </div>
          </div>
          <p className="my-3.5 text-fg-2">{info.blurb}</p>
          {kind === 'rush' && (
            <ButtonGroup className="mb-3.5" aria-label="Rush mode">
              {(['rush3', 'rush5', 'survival'] as const).map((m) => (
                <ButtonGroupItem key={m} active={prefs.rushMode === m} onClick={() => setPrefs({ rushMode: m })}>
                  {m === 'rush3' ? '3 min' : m === 'rush5' ? '5 min' : 'Survival'}
                </ButtonGroupItem>
              ))}
            </ButtonGroup>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            {unfinished && (
              <Button onClick={() => void start(unfinished)} disabled={!meta}>
                <Icon name="play" />
                Resume · {unfinished.score} solved
              </Button>
            )}
            <Button
              variant={unfinished ? 'outline' : 'default'}
              onClick={() => void start()}
              disabled={!meta || !history}
            >
              {!unfinished && <Icon name="play" />}
              Start {unfinished ? 'new' : ''} {kind === 'rush' ? RUNS[mode].label.replace('Puzzle Rush · ', '') : ''}
            </Button>
          </div>
        </Card>
        <RecentRuns runs={history} />
      </div>
    );
  }

  const remaining = remainingMs(run, now);
  const timed = Number.isFinite(remaining);
  const color = solver.state?.color ?? (puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w') : 'w');
  const marks = flash
    ? [
        { square: flash.slice(0, 2), color: MARK.wrong },
        { square: flash.slice(2, 4), color: MARK.wrong },
      ]
    : [];
  const st = solver.state;
  const lastUci = st?.last;
  // not while the next one loads: a skipped puzzle stays up until then
  const onMove = !loading && st?.status === 'play' && !st.pending ? (u: string) => solver.play(u) : undefined;

  const shownFen = puzzle ? solver.fen : EMPTY_FEN;
  const combo = run.combo;
  const nextAt = nextComboAt(combo);
  const lives = Number.isFinite(cfg.lives) ? cfg.lives - run.errors : undefined;
  const bonusFresh = run.bonus && now - run.bonus.at < 1200;

  return (
    <div className={PUZZLE_GRID}>
      <Card className={PUZZLE_BOARD}>
        <LoadingBoard
          busy={loading || (!puzzle && !failed)}
          hasPuzzle={Boolean(puzzle)}
          label={run.puzzles.length ? 'Loading the next puzzle…' : 'Loading the first puzzle…'}
        >
          <Board
            fen={puzzle ? solver.fen : EMPTY_FEN}
            orientation={color === 'w' ? 'white' : 'black'}
            lastMove={lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : undefined}
            onMove={onMove}
            movable={color}
            marks={marks}
            shapes={shapes?.fen === shownFen ? shapes.list : []}
            onShapes={(list) => setShapes({ fen: shownFen, list })}
          />
        </LoadingBoard>
        {/* outside the loader, so the field keeps the focus from one puzzle to the next */}
        <TypedMove
          fen={puzzle ? solver.fen : EMPTY_FEN}
          lastMove={lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : undefined}
          onMove={onMove}
          movable={color}
        />
      </Card>
      <div className={PUZZLE_PANEL}>
        <Card>
          <div className="flex items-end justify-between gap-3">
            <div className="my-3 text-5xl leading-none font-bold tracking-tight max-sm:text-4xl">
              {run.score}
              <small className="ml-2 text-sm font-medium tracking-normal text-muted-foreground">solved</small>
            </div>
            {timed && (
              <div
                className={cn(
                  'relative rounded-xl border border-border bg-muted px-3.5 py-1 text-3xl font-bold tabular-nums max-sm:text-2xl',
                  remaining < 20_000 && 'border-destructive text-destructive',
                )}
              >
                {fmtClock(remaining)}
                {bonusFresh && (
                  <span className="absolute -top-4.5 right-2 text-sm font-bold text-ok">+{run.bonus!.ms / 1000}s</span>
                )}
              </div>
            )}
          </div>
          {!run.startedAt && (
            <p className="text-sm text-muted-foreground">
              {timed
                ? 'The clock starts with your first move and stops while a puzzle loads.'
                : 'Take your time. You can leave and resume this run later.'}
            </p>
          )}
          {failed ? (
            <div className="my-2.5 flex flex-wrap items-center gap-2.5" role="alert">
              <span className="text-sm text-muted-foreground">
                {loadProblem(failed, "Couldn't load the next puzzle.")}
              </span>
              <RetryButton size="sm" error={failed} onRetry={() => void show(idx.current)} />
            </div>
          ) : puzzle ? (
            <p className="my-2.5 flex flex-wrap items-center gap-1.5">
              <SideKing side={color} className="size-7 rounded-lg" />
              Your turn: <b>{color === 'w' ? 'White' : 'Black'}</b> to move
              <span className="text-xs text-muted-foreground"> · rated {puzzle.rating}</span>
            </p>
          ) : (
            <Skeleton className="my-3.5 h-4 w-40" />
          )}
          {cfg.combo && (
            <div className="grid gap-1" aria-label={`Combo ${combo}`}>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <i
                  className="block h-full bg-primary transition-[width] duration-150"
                  style={{ width: `${Math.min(100, (combo / nextAt) * 100)}%` }}
                />
              </div>
              <span className="text-xs text-muted-foreground">
                Combo <b>{combo}</b> · next bonus at {nextAt}
              </span>
            </div>
          )}
          {lives !== undefined && (
            <div className="mt-1.5 flex gap-1.5" aria-label={`${lives} lives left`}>
              {Array.from({ length: cfg.lives }, (_, i) => (
                <span key={i} className={i < lives ? 'text-destructive' : 'text-border'}>
                  <Icon name={cfg.lives === 1 ? 'flame' : 'heart'} className="size-5.5" />
                </span>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            {cfg.skips > 0 && (
              <Button
                variant="outline"
                disabled={run.skipsLeft <= 0 || !puzzle || st?.status !== 'play'}
                onClick={() => {
                  if (!puzzle) return;
                  dispatch({ type: 'skip', now: performance.now(), id: puzzle.id, rating: puzzle.rating });
                  void save();
                  advance();
                }}
              >
                <Icon name="last" />
                Skip ({run.skipsLeft})
              </Button>
            )}
            <Button variant="outline" onClick={() => dispatch({ type: 'end', now: performance.now() })}>
              End run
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
          </div>
        </Card>
        <Card>
          <h2>This run</h2>
          {run.puzzles.length ? (
            <RunPuzzles puzzles={run.puzzles} />
          ) : (
            <span className="text-xs text-muted-foreground">Solved puzzles show up here.</span>
          )}
        </Card>
      </div>
      {help && <ShortcutHelp keys={RUN_KEYS} onClose={() => setHelp(false)} />}
    </div>
  );
}

function RecentRuns({ runs }: { runs?: PuzzleRun[] }) {
  if (!runs) return <Card />;
  const recent = runs.slice(0, 8);
  return (
    <Card>
      <h2>Recent runs</h2>
      {!recent.length ? (
        <p className="text-sm text-muted-foreground">No runs yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th className="left">Date</th>
              <th>Score</th>
              <th>Highest</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((r) => (
              <tr key={r.id}>
                <td className="left">
                  <Link to={runPath(r)}>
                    {new Date(r.at).toLocaleString(undefined, {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Link>
                  {r.open && <span className="text-muted-foreground"> · not finished</span>}
                </td>
                <td>
                  <b>{r.score}</b>
                </td>
                <td>{r.highest || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
