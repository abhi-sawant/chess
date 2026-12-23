import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ReactNode } from 'react';
import Icon from '../../ui/Icon';
import { retryTally, type RetryResult } from '../retry';
import type { MoveReview } from '../types';
import { ClsDot } from './MoveCard';

export interface RetryState {
  list: MoveReview[];
  idx: number;
  /** unknown: the engine could not say whether the move is good */
  status: 'try' | 'checking' | 'right' | 'wrong' | 'unknown' | 'solution';
  /** UCI + SAN of the latest attempt */
  attempt?: { uci: string; san: string };
  feedback?: string;
  results: Record<number, RetryResult>;
}

interface Props {
  state: RetryState;
  names: { w: string; b: string };
  onSolution: () => void;
  onAgain: () => void;
  onNext: () => void;
  onPrev: () => void;
  onExit: () => void;
}

const RESULT: Record<RetryResult, string> = {
  solved: 'solved',
  helped: 'solution shown',
  failed: 'not solved',
  skipped: 'skipped',
};

/** How a finished round went, until it is closed or another one starts. */
export function RetryDone({
  list,
  results,
  onMissed,
  onClose,
  next,
  className,
}: Pick<RetryState, 'list' | 'results'> & {
  /** retry the ones that were not solved alone */
  onMissed: (missed: MoveReview[]) => void;
  onClose: () => void;
  /** the button to the next game to review, if there is one */
  next?: ReactNode;
  className?: string;
}) {
  const t = retryTally(list, results);
  return (
    <section
      className={cn('bg-accent px-4 py-3.5', className)}
      aria-label="Learn from your mistakes: result"
      role="status"
    >
      <h2 className="m-0">{t.missed.length ? 'Round finished' : 'All solved'}</h2>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {(
          [
            ['Solved', t.solved],
            ['Solution shown', t.helped],
            ['Not solved', t.skipped],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="m-0 font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
        {t.missed.length > 0 && (
          <Button onClick={() => onMissed(t.missed)}>
            <Icon name="retry" /> Retry missed ones ({t.missed.length})
          </Button>
        )}
        {next}
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    </section>
  );
}

function Message({ state, m, names }: Pick<Props, 'state' | 'names'> & { m: MoveReview }) {
  const side = m.color === 'w' ? 'White' : 'Black';
  const moveName = `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`;
  return (
    <p className="mt-2 text-base review-short:text-sm review-stacked:text-sm" role="status">
      {state.status === 'try' && (
        <>
          You played <ClsDot cls={m.cls} /> <strong>{moveName}</strong>. Find a better move for {side} ({names[m.color]}
          ).
        </>
      )}
      {state.status === 'checking' && (
        <>
          Checking <strong>{state.attempt?.san}</strong>…
        </>
      )}
      {state.status === 'right' && (
        <span className="text-ok">
          <Icon name="check" /> <strong>{state.attempt?.san}</strong>: {state.feedback ?? 'Correct!'}
        </span>
      )}
      {state.status === 'wrong' && (
        <span className="text-destructive">
          <Icon name="x" /> <strong>{state.attempt?.san}</strong>: {state.feedback ?? "That's not it."}
        </span>
      )}
      {state.status === 'unknown' && (
        <>
          Could not check <strong>{state.attempt?.san}</strong>: the engine gave no answer.
        </>
      )}
      {state.status === 'solution' && (
        <>
          The best move was <strong>{m.bestSan}</strong>.
        </>
      )}
    </p>
  );
}

function Buttons({ state, onSolution, onAgain, onNext, onPrev, onExit }: Omit<Props, 'names'>) {
  const over = state.status === 'right' || state.status === 'solution';
  const last = state.idx + 1 === state.list.length;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2.5 review-stacked:mt-1.5 review-stacked:gap-1.5">
      {(state.status === 'wrong' || state.status === 'unknown') && <Button onClick={onAgain}>Try again</Button>}
      {(state.status === 'try' || state.status === 'wrong' || state.status === 'unknown') && (
        <Button variant="outline" onClick={onSolution}>
          Show solution
        </Button>
      )}
      <Button variant="outline" onClick={onPrev} disabled={state.idx === 0} aria-label="Previous mistake">
        <Icon name="prev" />
        <span className="review-stacked:hidden">Previous</span>
      </Button>
      <Button variant={over ? 'default' : 'outline'} onClick={onNext}>
        {last ? 'Finish' : over ? 'Next' : 'Skip'}
        {!last && <Icon name="next" />}
      </Button>
      <Button variant="outline" onClick={onExit} className="review-stacked:ml-auto">
        Exit
      </Button>
    </div>
  );
}

/**
 * The task and its buttons right under the board, in place of the stepping row, where the page is stacked: the panel
 * starts below the edge of a phone's screen.
 */
export function RetryBar(p: Props) {
  const m = p.state.list[p.state.idx];
  if (!m) return null;
  return (
    <div className="review-wide:hidden">
      <Message state={p.state} m={m} names={p.names} />
      <Buttons {...p} />
    </div>
  );
}

export default function RetryPanel({ state, names, onSolution, onAgain, onNext, onPrev, onExit }: Props) {
  const m = state.list[state.idx];
  const done = Object.values(state.results);
  const solved = done.filter((r) => r === 'solved').length;
  if (!m) {
    return (
      <section className="bg-accent px-4 py-3.5" aria-label="Learn from your mistakes">
        <h2>Learn from your mistakes</h2>
        <p className="text-sm text-muted-foreground">No inaccuracies, mistakes or blunders to retry. Well played!</p>
        <div className="flex flex-wrap items-center gap-2.5 mt-2">
          <Button variant="outline" onClick={onExit}>
            Close
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section className="bg-accent px-4 py-3.5" aria-label="Learn from your mistakes">
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h2 className="m-0">Learn from your mistakes</h2>
        <span className="text-xs text-muted-foreground">
          {state.idx + 1} / {state.list.length} · {solved} solved
        </span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.25">
        {state.list.map((x, i) => {
          const result = state.results[x.ply];
          const label = `${Math.ceil(x.ply / 2)}. ${x.san}${result ? `, ${RESULT[result]}` : ''}`;
          return (
            <span
              key={x.ply}
              role="img"
              aria-label={i === state.idx ? `${label}, now` : label}
              title={label}
              className={cn(
                'grid size-4 place-items-center rounded-full border border-input text-card [&_svg]:size-3 [&_svg]:stroke-3',
                result === 'solved' && 'border-ok bg-ok',
                result === 'helped' && 'border-warn bg-warn',
                result === 'failed' && 'border-destructive bg-destructive',
                result === 'skipped' && 'border-draw bg-draw',
                i === state.idx && 'outline-2 outline-offset-1 outline-primary',
              )}
            >
              {(result === 'solved' || result === 'helped') && <Icon name="check" />}
              {result === 'failed' && <Icon name="x" />}
            </span>
          );
        })}
      </div>
      <div className="review-stacked:hidden">
        <Message state={state} m={m} names={names} />
        <Buttons
          state={state}
          onSolution={onSolution}
          onAgain={onAgain}
          onNext={onNext}
          onPrev={onPrev}
          onExit={onExit}
        />
      </div>
    </section>
  );
}
