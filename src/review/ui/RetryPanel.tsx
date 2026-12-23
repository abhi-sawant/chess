import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import Icon from '../../ui/Icon';
import type { MoveReview } from '../types';
import { ClsDot } from './MoveCard';

export interface RetryState {
  list: MoveReview[];
  idx: number;
  status: 'try' | 'checking' | 'right' | 'wrong' | 'solution';
  /** UCI + SAN of the latest attempt */
  attempt?: { uci: string; san: string };
  feedback?: string;
  results: Record<number, 'solved' | 'failed' | 'skipped'>;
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

function Message({ state, m, names }: Pick<Props, 'state' | 'names'> & { m: MoveReview }) {
  const side = m.color === 'w' ? 'White' : 'Black';
  const moveName = `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`;
  return (
    <p className="mt-2 text-base review-stacked:text-sm" role="status">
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
      {state.status === 'wrong' && <Button onClick={onAgain}>Try again</Button>}
      {(state.status === 'try' || state.status === 'wrong') && (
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
        {state.list.map((x, i) => (
          <span
            key={x.ply}
            className={cn(
              'size-3 rounded-full bg-border',
              state.results[x.ply] === 'solved' && 'bg-ok',
              state.results[x.ply] === 'failed' && 'bg-destructive',
              state.results[x.ply] === 'skipped' && 'bg-draw',
              i === state.idx && 'outline-2 outline-offset-1 outline-primary',
            )}
            title={`${Math.ceil(x.ply / 2)}. ${x.san}`}
          />
        ))}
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
