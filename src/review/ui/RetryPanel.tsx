import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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

export default function RetryPanel({ state, names, onSolution, onAgain, onNext, onPrev, onExit }: Props) {
  const m = state.list[state.idx];
  const done = Object.values(state.results);
  const solved = done.filter((r) => r === 'solved').length;
  if (!m) {
    return (
      <Card className="retry border-primary ring-[3px] ring-primary/15">
        <h2>Learn from your mistakes</h2>
        <p className="text-sm text-muted-foreground">No inaccuracies, mistakes or blunders to retry. Well played!</p>
        <div className="flex flex-wrap items-center gap-2.5 mt-2">
          <Button variant="outline" onClick={onExit}>
            Close
          </Button>
        </div>
      </Card>
    );
  }
  const side = m.color === 'w' ? 'White' : 'Black';
  const moveName = `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`;
  return (
    <Card className="retry border-primary ring-[3px] ring-primary/15">
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <h2 className="m-0">Learn from your mistakes</h2>
        <span className="text-xs text-muted-foreground">
          {state.idx + 1} / {state.list.length} · {solved} solved
        </span>
      </div>
      <div className="retrydots">
        {state.list.map((x, i) => (
          <span
            key={x.ply}
            className={`rdot ${state.results[x.ply] ?? ''}${i === state.idx ? ' cur' : ''}`}
            title={`${Math.ceil(x.ply / 2)}. ${x.san}`}
          />
        ))}
      </div>
      <p className="move-explain mt-2">
        {state.status === 'try' && (
          <>
            You played <ClsDot cls={m.cls} /> <strong>{moveName}</strong>. Find a better move for {side} (
            {names[m.color]}).
          </>
        )}
        {state.status === 'checking' && (
          <>
            Checking <strong>{state.attempt?.san}</strong>…
          </>
        )}
        {state.status === 'right' && (
          <span className="text-ok">
            ✓ <strong>{state.attempt?.san}</strong> — {state.feedback ?? 'Correct!'}
          </span>
        )}
        {state.status === 'wrong' && (
          <span className="text-destructive">
            ✗ <strong>{state.attempt?.san}</strong> — {state.feedback ?? "That's not it."}
          </span>
        )}
        {state.status === 'solution' && (
          <>
            The best move was <strong>{m.bestSan}</strong>.
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2.5 mt-2.5">
        {state.status === 'wrong' && <Button onClick={onAgain}>Try again</Button>}
        {(state.status === 'try' || state.status === 'wrong') && (
          <Button variant="outline" onClick={onSolution}>
            Show solution
          </Button>
        )}
        <Button variant="outline" onClick={onPrev} disabled={state.idx === 0}>
          ◀ Previous
        </Button>
        <Button
          variant={state.status === 'right' || state.status === 'solution' ? 'default' : 'outline'}
          onClick={onNext}
        >
          {state.idx + 1 === state.list.length
            ? 'Finish'
            : state.status === 'right' || state.status === 'solution'
              ? 'Next ▶'
              : 'Skip ▶'}
        </Button>
        <Button variant="outline" onClick={onExit}>
          Exit
        </Button>
      </div>
    </Card>
  );
}
