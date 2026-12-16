import { Tile } from '@/components/ui/tile';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, PageHeader } from '@/components/page-header';
import Icon, { type IconName } from '../ui/Icon';
import { requestById, requestDaily } from '../puzzles/client';
import { todayKey } from '../puzzles/daily';
import { provisional } from '../puzzles/glicko';
import { retryMyPuzzles, useMyPuzzles } from '../puzzles/myPuzzles';
import { useAttempts, usePuzzleProfile, useRuns } from '../puzzles/store';
import { angleLabel, themeInfo } from '../puzzles/themes';
import type { Puzzle } from '../puzzles/types';
import { NotInstalled, PuzzleNav } from '../puzzles/ui/common';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { LoadFailed, PuzzleLoading } from '../puzzles/ui/Loading';
import RunView, { type RunKind } from '../puzzles/ui/RunView';
import Trainer from '../puzzles/ui/Trainer';

function Head({ title, sub }: { title: string; sub?: React.ReactNode }) {
  return (
    <>
      <PageHeader title={title} sub={sub} />
      <PuzzleNav />
    </>
  );
}

function ModeCard({ to, icon, title, sub }: { to: string; icon: IconName; title: string; sub: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 text-foreground no-underline shadow-card transition-colors hover:border-primary max-sm:gap-2.5 max-sm:px-3 max-sm:py-2.5"
    >
      <Tile tone="soft" className="max-sm:size-8">
        <Icon name={icon} />
      </Tile>
      <div>
        <b className="block font-semibold">{title}</b>
        <small className="block text-xs text-muted-foreground max-sm:hidden">{sub}</small>
      </div>
    </Link>
  );
}

const bestOf = (rs?: { score: number }[]) => rs?.reduce((b, r) => Math.max(b, r.score), 0) ?? 0;

/** /puzzles: rated training plus the other modes. */
export default function Puzzles() {
  const meta = usePuzzleMeta();
  const profile = usePuzzleProfile();
  const { puzzles: mine, failed: mineFailed } = useMyPuzzles();
  const storm = useRuns('storm');
  const streak = useRuns('streak');
  const rush = useRuns('rush3');
  const today = useAttempts(todayKey());
  const dailyDone = today?.some((a) => a.mode === 'daily');
  return (
    <>
      <Head
        title="Puzzles"
        sub={
          <>
            {meta ? `${meta.total.toLocaleString()} puzzles from the lichess database` : 'Tactics training'}
            {profile ? ` · rating ${Math.round(profile.rating)}${provisional(profile) ? '?' : ''}` : ''}
          </>
        }
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3.5 max-sm:grid-cols-2 max-sm:gap-2.5">
        <ModeCard to="/puzzles/storm" icon="bolt" title="Puzzle Storm" sub={`3 minutes · best ${bestOf(storm)}`} />
        <ModeCard
          to="/puzzles/streak"
          icon="flame"
          title="Puzzle Streak"
          sub={`One mistake ends it · best ${bestOf(streak)}`}
        />
        <ModeCard to="/puzzles/rush" icon="clock" title="Puzzle Rush" sub={`Three strikes · best ${bestOf(rush)}`} />
        <ModeCard
          to="/puzzles/daily"
          icon="calendar"
          title="Daily puzzle"
          sub={dailyDone ? 'Done for today' : 'A new one every day'}
        />
        <ModeCard
          to="/puzzles/train/mine"
          icon="review"
          title="From my games"
          sub={
            mine ? (
              `${mine.length} of your mistakes`
            ) : mineFailed ? (
              'Your reviewed mistakes'
            ) : (
              <Skeleton className="mt-1 h-3 w-28" />
            )
          }
        />
      </div>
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
  const title = kind === 'storm' ? 'Puzzle Storm' : kind === 'streak' ? 'Puzzle Streak' : 'Puzzle Rush';
  return (
    <>
      <Head title={title} />
      <RunView key={kind} kind={kind} />
    </>
  );
}
