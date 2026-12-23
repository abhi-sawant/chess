import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Tile } from '@/components/ui/tile';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import Board from '../../review/Board';
import Icon, { type IconName } from '../../ui/Icon';
import { requestPuzzle } from '../client';
import { usePuzzlePrefs } from '../prefs';
import {
  RUNS,
  fmtClock,
  newRun,
  nextComboAt,
  remainingMs,
  resumeRun,
  runReducer,
  toRun,
  type RunEvent,
  type RunState,
} from '../run';
import type { MoveResult, SolveState } from '../solve';
import { puzzleStore, useRuns } from '../store';
import type { Puzzle, PuzzleAttempt, PuzzleMode, PuzzleRun, RunMode } from '../types';
import { NotInstalled } from './common';
import { useFlash, usePuzzleMeta, useSolver } from './hooks';
import { LoadingBoard } from './Loading';

const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

export type RunKind = 'storm' | 'streak' | 'rush';

const INFO: Record<RunKind, { icon: IconName; title: string; blurb: string }> = {
  storm: {
    icon: 'bolt',
    title: 'Puzzle Storm',
    blurb:
      'Solve as many puzzles as you can in 3 minutes. They get harder as you go. Every 5, 12, 20 and 30 correct moves in a row add time; a wrong move costs 10 seconds and moves on.',
  },
  streak: {
    icon: 'flame',
    title: 'Puzzle Streak',
    blurb:
      'Puzzles of rising difficulty with no clock. One wrong move ends the streak. You can skip one puzzle per run.',
  },
  rush: {
    icon: 'clock',
    title: 'Puzzle Rush',
    blurb:
      'Rising difficulty against the clock (3 or 5 minutes) or with no clock in Survival. Three mistakes and the run is over.',
  },
};

const attemptMode = (m: RunMode): PuzzleMode => (m === 'storm' ? 'storm' : m === 'streak' ? 'streak' : 'rush');

export default function RunView({ kind }: { kind: RunKind }) {
  const meta = usePuzzleMeta();
  const [prefs, setPrefs] = usePuzzlePrefs();
  const mode: RunMode = kind === 'rush' ? prefs.rushMode : kind;
  const cfg = RUNS[mode];
  const history = useRuns(mode);
  const best = history?.reduce((b, r) => Math.max(b, r.score), 0) ?? 0;
  const unfinished = history?.find((r) => r.open);

  const [phase, setPhase] = useState<'intro' | 'play' | 'over'>('intro');
  const [run, setRun] = useState<RunState>(() => newRun(mode));
  const runRef = useRef(run);
  const [puzzle, setPuzzle] = useState<Puzzle>();
  const [now, setNow] = useState(() => performance.now());
  const [prevBest, setPrevBest] = useState(0);
  const [flash, showFlash] = useFlash(500);
  const [err, setErr] = useState('');
  /** the next puzzle is on its way */
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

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
  const save = useCallback((o: { attempt?: PuzzleAttempt; current?: Puzzle } = {}) => {
    const s = runRef.current;
    saved.current = s;
    void puzzleStore.saveRun(toRun(s, runAt.current, performance.now(), o.current), o.attempt);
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
      setFailed(false);
      setLoading(true);
      let p: Puzzle | undefined;
      try {
        p = await fetchAt(i);
      } catch {
        if (requests === prefetch.current) {
          setFailed(true);
          setLoading(false);
        }
        return;
      }
      if (requests !== prefetch.current || !mounted.current) return;
      setLoading(false);
      if (runRef.current.over) return;
      if (!p) {
        setErr('Ran out of puzzles.');
        dispatch({ type: 'end', now: performance.now() });
        return;
      }
      setPuzzle(p);
      shownAt.current = performance.now();
      // an open run keeps the puzzle on the board, so coming back doesn't swap it for another
      if (i > 0 && !cfg.timeMs) save({ current: p });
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

  const note = useCallback(
    (p: Puzzle, solved: boolean) => {
      save({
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
      });
    },
    [mode, save],
  );

  const onResult = useCallback(
    (r: MoveResult, s: SolveState) => {
      const t = performance.now();
      const p = s.puzzle;
      if (r === 'correct') dispatch({ type: 'move', now: t });
      else if (r === 'solved') {
        dispatch({ type: 'move', now: t });
        dispatch({ type: 'solved', now: t, id: p.id, rating: p.rating });
        note(p, true);
        window.setTimeout(advance, 150);
      } else {
        dispatch({ type: 'wrong', now: t, id: p.id, rating: p.rating });
        note(p, false);
        window.setTimeout(advance, 450);
      }
    },
    [dispatch, note, advance],
  );

  const solver = useSolver(phase === 'play' ? puzzle : undefined, {
    sounds: prefs.sounds,
    setupDelay: 250,
    replyDelay: 220,
    onResult,
  });

  const start = async (resume?: PuzzleRun) => {
    setErr('');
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
    setPrevBest(history?.reduce((b, r) => (r.at === resume?.at ? b : Math.max(b, r.score)), 0) ?? 0);
    setPuzzle(undefined);
    setPhase('play');
    void show(idx.current);
  };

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
  useEffect(() => {
    if (phase !== 'play' || !run.over) return;
    setPhase('over');
    if (saved.current !== runRef.current) save();
  }, [run.over, phase, save]);

  if (meta === null) return <NotInstalled />;
  const info = INFO[kind];

  if (phase === 'intro') {
    return (
      <div className="grid2">
        <Card>
          <div className="flex items-center gap-3">
            <Tile tone="soft">
              <Icon name={info.icon} />
            </Tile>
            <div>
              <b className="block text-lg font-semibold">{info.title}</b>
              <small className="block text-xs text-muted-foreground">Unrated · best {best}</small>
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
        { square: flash.slice(0, 2), color: '#c4493b' },
        { square: flash.slice(2, 4), color: '#c4493b' },
      ]
    : [];
  const st = solver.state;
  const lastUci = st?.last;

  if (phase === 'over') {
    const acc = run.moves + run.errors ? Math.round((run.moves / (run.moves + run.errors)) * 100) : 0;
    const secs = ((run.endedAt ?? 0) - (run.startedAt ?? 0)) / 1000;
    return (
      <div className="grid2">
        <Card>
          <div className="flex items-center gap-3">
            <Tile tone="soft">
              <Icon name={info.icon} />
            </Tile>
            <div>
              <b className="block font-semibold">{cfg.label}</b>
              <small className="block text-xs text-muted-foreground">
                {run.score > prevBest ? 'New personal best!' : `Personal best: ${Math.max(prevBest, run.score)}`}
              </small>
            </div>
          </div>
          <div className="my-3 text-5xl leading-none font-bold tracking-tight max-sm:text-4xl">
            {run.score}
            <small className="ml-2 text-sm font-medium tracking-normal text-muted-foreground">puzzles solved</small>
          </div>
          <div className="my-2.5 grid grid-cols-3 gap-3 max-sm:flex max-sm:flex-wrap max-sm:gap-2 [&>div]:rounded-xl [&>div]:bg-muted [&>div]:px-3.5 [&>div]:py-3 max-sm:[&>div]:flex-auto max-sm:[&>div]:px-2.5">
            <div>
              <small className="text-xs text-muted-foreground">Moves</small>
              <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">{run.moves}</b>
            </div>
            <div>
              <small className="text-xs text-muted-foreground">Accuracy</small>
              <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">{acc}%</b>
            </div>
            <div>
              <small className="text-xs text-muted-foreground">Mistakes</small>
              <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">{run.errors}</b>
            </div>
            {cfg.combo && (
              <div>
                <small className="text-xs text-muted-foreground">Best combo</small>
                <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">{run.bestCombo}</b>
              </div>
            )}
            <div>
              <small className="text-xs text-muted-foreground">Highest solved</small>
              <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">{run.highest || '—'}</b>
            </div>
            <div>
              <small className="text-xs text-muted-foreground">Time per puzzle</small>
              <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">
                {run.puzzles.length ? `${(secs / run.puzzles.length).toFixed(1)}s` : '—'}
              </b>
            </div>
          </div>
          {err && <p className="text-sm text-muted-foreground">{err}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <Button onClick={() => void start()}>
              <Icon name="retry" />
              Play again
            </Button>
            <Button variant="outline" onClick={() => setPhase('intro')}>
              Back
            </Button>
          </div>
        </Card>
        <Card>
          <h2>Puzzles in this run</h2>
          <p className="mb-2.5 text-sm text-muted-foreground">Open one to replay it at your own pace.</p>
          <div className="flex flex-wrap gap-1.5">
            {run.puzzles.map((p, i) => (
              <Link
                key={i}
                to={`/puzzles/p/${p.id}?r=${p.rating}`}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1.5 text-xs font-semibold no-underline',
                  p.solved ? 'bg-ok/15 text-ok' : 'bg-destructive/15 text-destructive',
                )}
                title={p.solved ? 'Solved' : 'Missed'}
              >
                <Icon name={p.solved ? 'check' : 'x'} size="sm" />
                {p.rating}
              </Link>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  const combo = run.combo;
  const nextAt = nextComboAt(combo);
  const lives = Number.isFinite(cfg.lives) ? cfg.lives - run.errors : undefined;
  const bonusFresh = run.bonus && now - run.bonus.at < 1200;

  return (
    <div className="review puzzle flex-1">
      <div className="boardcol">
        <LoadingBoard
          busy={loading || (!puzzle && !failed)}
          hasPuzzle={Boolean(puzzle)}
          label={run.puzzles.length ? 'Loading the next puzzle…' : 'Loading the first puzzle…'}
        >
          <Board
            fen={puzzle ? solver.fen : EMPTY_FEN}
            orientation={color === 'w' ? 'white' : 'black'}
            lastMove={lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : undefined}
            onMove={
              st?.status === 'play' && !st.pending
                ? (u) => {
                    if (solver.play(u) === 'wrong') showFlash(u);
                  }
                : undefined
            }
            movable={color}
            marks={marks}
          />
        </LoadingBoard>
      </div>
      <div className="sidecol">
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
                ? 'The clock starts with your first move.'
                : 'Take your time. You can leave and resume this run later.'}
            </p>
          )}
          {failed ? (
            <div className="my-2.5 flex flex-wrap items-center gap-2.5" role="alert">
              <span className="text-sm text-muted-foreground">Couldn't load the next puzzle.</span>
              <Button size="sm" onClick={() => void show(idx.current)}>
                <Icon name="retry" />
                Try again
              </Button>
            </div>
          ) : puzzle ? (
            <p className="my-2.5">
              <i className={`side${color === 'b' ? ' b' : ''}`} />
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
                  save();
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
          </div>
        </Card>
        <Card>
          <h2>This run</h2>
          <div className="flex flex-wrap gap-1.5">
            {run.puzzles.length ? (
              run.puzzles.map((p, i) => (
                <span
                  key={i}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1.5 text-xs font-semibold no-underline',
                    p.solved ? 'bg-ok/15 text-ok' : 'bg-destructive/15 text-destructive',
                  )}
                >
                  <Icon name={p.solved ? 'check' : 'x'} size="sm" />
                  {p.rating}
                </span>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">Solved puzzles show up here.</span>
            )}
          </div>
        </Card>
      </div>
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
                  {new Date(r.at).toLocaleString(undefined, {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {r.open && <span className="text-muted-foreground"> · not finished</span>}
                </td>
                <td>
                  <b>{r.score}</b>
                </td>
                <td>{r.highest || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
