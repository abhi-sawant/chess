import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { requestById, requestDaily } from '../puzzles/client';
import { retryMyPuzzles, useMyPuzzles } from '../puzzles/myPuzzles';
import { angleLabel, themeInfo } from '../puzzles/themes';
import type { Puzzle } from '../puzzles/types';
import { NotInstalled, PuzzleNav } from '../puzzles/ui/common';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { LoadFailed, PuzzleLoading } from '../puzzles/ui/Loading';
import RunView, { type RunKind } from '../puzzles/ui/RunView';
import Trainer from '../puzzles/ui/Trainer';

/** The puzzle header row. `sub` names what is being played when the tabs alone don't say it. */
function Head({ title, sub }: { title?: string; sub?: string }) {
  return (
    <>
      <PageHeader title="Puzzles">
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
function useOnePuzzle(load: (() => Promise<Puzzle | undefined>) | undefined) {
  const [puzzle, setPuzzle] = useState<Puzzle | null>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setPuzzle(undefined);
    setFailed(false);
    if (!load) return;
    let live = true;
    load().then(
      (p) => live && setPuzzle(p ?? null),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [load, tries]);
  return { puzzle, failed, retry: () => setTries((n) => n + 1) };
}

/** /puzzles/p/:id (replay or deep link). `?r=` is the puzzle rating, which narrows the search. */
export function PuzzleSingle() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const meta = usePuzzleMeta();
  const own = id.startsWith('g-');
  const mine = useMyPuzzles(own);
  const rating = Number(search.get('r')) || undefined;
  const load = useCallback(() => requestById(id, rating), [id, rating]);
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
              <Button asChild variant="outline">
                <Link to="/puzzles">All puzzles</Link>
              </Button>
            }
          />
        </Card>
      ) : puzzle ? (
        <Trainer key={puzzle.id} angle="mix" fixed={puzzle} fixedMode={puzzle.source === 'mine' ? 'mine' : 'casual'} />
      ) : (
        <PuzzleLoading label="Finding the puzzle…" />
      )}
    </>
  );
}

/** /puzzles/daily */
export function PuzzleDaily() {
  const meta = usePuzzleMeta();
  const { puzzle, failed, retry } = useOnePuzzle(meta ? requestDaily : undefined);
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <>
      <Head title="Daily puzzle" sub={date} />
      {meta === null ? (
        <NotInstalled />
      ) : puzzle ? (
        <Trainer key={puzzle.id} angle="mix" fixed={puzzle} fixedMode="daily" />
      ) : failed ? (
        <LoadFailed onRetry={retry} />
      ) : puzzle === null ? (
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
