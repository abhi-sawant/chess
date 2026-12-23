import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { requestById, requestDaily } from '../puzzles/client';
import { retryMyPuzzles, useMyPuzzles } from '../puzzles/myPuzzles';
import { parseRunId, RUNS, runPath } from '../puzzles/run';
import { puzzleStore, useRun } from '../puzzles/store';
import { angleLabel, themeInfo } from '../puzzles/themes';
import type { Puzzle, PuzzleAttempt } from '../puzzles/types';
import { NotInstalled, PUZZLE_HEADER, PuzzleNav } from '../puzzles/ui/common';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { LoadFailed, PuzzleLoading } from '../puzzles/ui/Loading';
import RunResult from '../puzzles/ui/RunResult';
import RunView, { type RunKind } from '../puzzles/ui/RunView';
import Trainer from '../puzzles/ui/Trainer';
import Icon from '../ui/Icon';

/** The puzzle header row. `sub` names what is being played when the tabs alone don't say it. */
function Head({ title, sub }: { title?: string; sub?: string }) {
  return (
    <>
      <PageHeader title="Puzzles" className={PUZZLE_HEADER}>
        <PuzzleNav />
      </PageHeader>
      {title && (
        <p className="text-sm text-muted-foreground">
          <b className="font-semibold text-foreground">{title}</b>
          {sub && ` · ${sub}`}
        </p>
      )}
    </>
  );
}

/** /puzzles/train: rated training. */
export default function Puzzles() {
  return (
    <>
      <Head />
      <Trainer angle="mix" />
    </>
  );
}

/** /puzzles/train/:angle */
export function PuzzleTrain() {
  const { angle = 'mix' } = useParams();
  const desc =
    angle === 'mine'
      ? 'Mistakes, misses and blunders from your reviewed games. Find the move you missed.'
      : angle.startsWith('opening:')
        ? 'Puzzles from games that started with this opening.'
        : themeInfo(angle).desc;
  return (
    <>
      <Head title={angleLabel(angle)} sub={desc} />
      <Trainer key={angle} angle={angle} />
    </>
  );
}

/** Loads one puzzle: undefined while loading, null when there is none. `load` must be stable (useCallback). */
function useOnePuzzle<T extends object = Puzzle>(load: ((signal: AbortSignal) => Promise<T | undefined>) | undefined) {
  const [puzzle, setPuzzle] = useState<T | null>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setPuzzle(undefined);
    setFailed(false);
    if (!load) return;
    let live = true;
    const left = new AbortController();
    load(left.signal).then(
      (p) => live && setPuzzle(p ?? null),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      left.abort(); // stops a search that is still downloading
    };
  }, [load, tries]);
  return { puzzle, failed, retry: () => setTries((n) => n + 1) };
}

/** The compressed files hold about 58 bytes per puzzle. */
const megabytes = (puzzles: number) => Math.round((puzzles * 58) / 1e6 / 10) * 10;

/** /puzzles/p/:id (replay or deep link). `?r=` is the puzzle rating, which narrows the search. */
export function PuzzleSingle() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const meta = usePuzzleMeta();
  const own = id.startsWith('g-');
  const mine = useMyPuzzles(own);
  const rating = Number(search.get('r')) || undefined;
  /** the id the user agreed to search the whole database for */
  const [everywhere, setEverywhere] = useState<string>();
  const [progress, setProgress] = useState<[number, number]>();
  const wide = everywhere === id;
  const load = useCallback(
    (signal: AbortSignal) => {
      setProgress(undefined);
      const onProgress = (done: number, of: number) => setProgress([done, of]);
      return requestById(id, { ratingHint: rating, everywhere: wide, signal, onProgress });
    },
    [id, rating, wide],
  );
  const found = useOnePuzzle(!own && meta ? load : undefined);
  const puzzle = own ? mine.puzzles && (mine.puzzles.find((p) => p.id === id) ?? null) : found.puzzle;
  const failed = own ? mine.failed && !mine.puzzles : found.failed;
  return (
    <>
      <Head title={own ? 'Puzzle from your game' : `Puzzle ${id}`} sub="Replay: does not change your rating" />
      {meta === null && !own ? (
        <NotInstalled />
      ) : failed ? (
        <LoadFailed onRetry={own ? retryMyPuzzles : found.retry} />
      ) : puzzle === null ? (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="Puzzle not found"
            className="max-sm:p-4"
            actions={
              <>
                {!own && !wide && (
                  <Button onClick={() => setEverywhere(id)}>
                    <Icon name="search" />
                    Search all puzzles
                  </Button>
                )}
                <Button asChild variant="outline">
                  <Link to="/puzzles">All puzzles</Link>
                </Button>
              </>
            }
          >
            {own
              ? 'It may come from an older review of the game.'
              : wide
                ? 'No puzzle has this id.'
                : `It isn't in the puzzle files on this device. Searching the whole database downloads up to ${meta ? megabytes(meta.total) : 360} MB.`}
          </EmptyState>
        </Card>
      ) : puzzle ? (
        <Trainer key={puzzle.id} angle="mix" fixed={puzzle} fixedMode={puzzle.source === 'mine' ? 'mine' : 'casual'} />
      ) : (
        <PuzzleLoading
          label={wide && progress ? `Searching file ${progress[0] + 1} of ${progress[1]}…` : 'Finding the puzzle…'}
          slowLabel={wide ? null : undefined}
        />
      )}
    </>
  );
}

/** The daily puzzle with today's first try at it, if there was one. */
async function loadDaily(): Promise<{ puzzle: Puzzle; tried?: PuzzleAttempt } | undefined> {
  const puzzle = await requestDaily();
  return puzzle && { puzzle, tried: await puzzleStore.dailyAttempt(puzzle.id) };
}

/** /puzzles/daily */
export function PuzzleDaily() {
  const meta = usePuzzleMeta();
  const { puzzle: today, failed, retry } = useOnePuzzle(meta ? loadDaily : undefined);
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <>
      <Head title="Daily puzzle" sub={date} />
      {meta === null ? (
        <NotInstalled />
      ) : today ? (
        <Trainer key={today.puzzle.id} angle="mix" fixed={today.puzzle} fixedMode="daily" tried={today.tried} />
      ) : failed ? (
        <LoadFailed onRetry={retry} />
      ) : today === null ? (
        <Card>
          <p className="text-sm text-muted-foreground">No daily puzzle available.</p>
        </Card>
      ) : (
        <PuzzleLoading label="Loading today’s puzzle…" />
      )}
    </>
  );
}

/** /puzzles/storm, /puzzles/streak, /puzzles/rush */
export function PuzzleRun({ kind }: { kind: RunKind }) {
  return (
    <>
      <Head />
      <RunView key={kind} kind={kind} />
    </>
  );
}

/** /puzzles/runs/:run: a saved run (see `runPath`); `?missed=1` goes through the puzzles missed in it. */
export function PuzzleRunPage() {
  const { run: id = '' } = useParams();
  const [search] = useSearchParams();
  const { state } = useLocation() as { state: { note?: string } | null };
  const key = parseRunId(id);
  const run = useRun(key?.mode, key?.at);
  const missed = search.get('missed') === '1';
  const queue = useMemo(
    () =>
      run
        ? { items: run.puzzles.filter((p) => !p.solved), back: { to: runPath(run), label: 'Back to the run' } }
        : undefined,
    [run],
  );
  return (
    <>
      <Head
        title={missed && run ? 'Missed puzzles' : undefined}
        sub={run ? `${RUNS[run.mode].label}, does not change your rating` : undefined}
      />
      {run === null ? (
        <Card className="p-0 max-sm:p-0">
          <EmptyState title="Run not found" className="max-sm:p-4">
            It may have been played on another device that hasn&apos;t synced yet.
          </EmptyState>
        </Card>
      ) : run && missed && queue?.items.length ? (
        <Trainer key={id} angle="mix" fixedMode="casual" queue={queue} />
      ) : (
        run && <RunResult run={run} note={state?.note} />
      )}
    </>
  );
}
