import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import Icon from '../../ui/Icon';
import { PUZZLE_BOARD, PUZZLE_GRID_TITLED, PUZZLE_PANEL } from './layout';
import { loadProblem, needsReload } from './loadProblem';

/** Loads shorter than this show no loader, so a cached puzzle does not flash one. */
const SHOW_AFTER = 200;
const SLOW_AFTER = 5000;

/** True once `on` has been true for `ms`. */
function useDelayed(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return;
    const h = window.setTimeout(() => setLate(true), ms);
    return () => {
      window.clearTimeout(h);
      setLate(false);
    };
  }, [on, ms]);
  return on && late;
}

/** An empty board whose dark squares light up in a diagonal wave, repeating every 3x3 squares like the logo. */
function EmptyBoard() {
  return (
    <div className="grid aspect-square w-full grid-cols-8 overflow-hidden rounded-sm opacity-60" aria-hidden>
      {Array.from({ length: 64 }, (_, i) => {
        const r = Math.floor(i / 8);
        const f = i % 8;
        return (
          <span key={i} className="bg-board-light">
            {(r + f) % 2 === 1 && (
              <span
                className="block size-full bg-board-dark motion-safe:animate-board-wave"
                style={{ animationDelay: `${((r % 3) + (f % 3)) * 160}ms` }}
              />
            )}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Shows an empty, clearly inactive board instead of `children` while a puzzle loads. `hasPuzzle`: a puzzle is
 * already on the board, so quick loads keep showing it instead of flashing the loader.
 */
export function LoadingBoard({
  busy,
  hasPuzzle = false,
  label,
  slowLabel = 'Still downloading puzzles…',
  children,
}: {
  busy: boolean;
  hasPuzzle?: boolean;
  label: string;
  /** null keeps `label`, when it already says how far along it is */
  slowLabel?: string | null;
  children?: ReactNode;
}) {
  const late = useDelayed(busy, SHOW_AFTER);
  const slow = useDelayed(busy, SLOW_AFTER);
  const show = busy && (late || !hasPuzzle);
  const text = slow && slowLabel ? slowLabel : label;
  return (
    <div className="relative" aria-busy={show}>
      {/* always mounted, so screen readers announce the change */}
      <span className="sr-only" role="status">
        {show ? text : ''}
      </span>
      {show ? (
        <>
          <EmptyBoard />
          <div className="absolute inset-0 grid place-items-center p-4" aria-hidden>
            <span className="rounded-full border bg-card px-4 py-2 text-center text-sm font-medium text-foreground shadow-card">
              {text}
            </span>
          </div>
        </>
      ) : (
        children
      )}
    </div>
  );
}

/** Placeholder in the shape of the "Your turn" card, so nothing jumps when the puzzle arrives. */
export function SolveSkeleton() {
  return (
    <div aria-hidden>
      <div className="flex items-center gap-3">
        <Skeleton className="size-10 rounded-xl" />
        <div className="grid gap-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-44" />
        </div>
      </div>
      <div className="mt-3 flex gap-2.5">
        <Skeleton className="h-9 w-20 rounded-lg" />
        <Skeleton className="h-9 w-32 rounded-lg" />
      </div>
    </div>
  );
}

/** A whole puzzle page while its one puzzle loads (daily, replay). */
export function PuzzleLoading({ label, slowLabel }: { label: string; slowLabel?: string | null }) {
  return (
    <div className={PUZZLE_GRID_TITLED}>
      <Card className={PUZZLE_BOARD}>
        <LoadingBoard busy label={label} slowLabel={slowLabel} />
      </Card>
      <div className={PUZZLE_PANEL}>
        <Card>
          <SolveSkeleton />
        </Card>
      </div>
    </div>
  );
}

/** What to do about a load that failed. A script that a newer version replaced doesn't come back without a reload. */
export function RetryButton({ error, onRetry, size }: { error: unknown; onRetry: () => void; size?: 'sm' }) {
  const reload = needsReload(error);
  return (
    <Button size={size} onClick={reload ? () => location.reload() : onRetry}>
      <Icon name="retry" />
      {reload ? 'Reload' : 'Try again'}
    </Button>
  );
}

export function LoadFailed({ error, onRetry }: { error?: unknown; onRetry: () => void }) {
  return (
    <Card className="p-0 max-sm:p-0">
      <EmptyState
        title="Couldn't load the puzzle"
        className="max-sm:p-4"
        actions={<RetryButton error={error} onRetry={onRetry} />}
      >
        {loadProblem(error, 'Check your connection, then try again.')}
      </EmptyState>
    </Card>
  );
}
