import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { BoardProps } from '../Board';
import { keyIsTaken } from '../keys';
import { describePosition, parseTyped } from '../speech';

/**
 * The board without a pointer, placed right after a `Board` with the same props: says the last move and the side to
 * move, and takes a typed move. The field shows only while it has the focus (Tab, or M), so it takes no room.
 */
export default function TypedMove({
  fen,
  lastMove,
  san,
  onMove,
  movable,
}: Pick<BoardProps, 'fen' | 'lastMove' | 'onMove' | 'movable'> & {
  /** the last move in SAN where it is known: it says captures too */
  san?: string;
}) {
  const [text, setText] = useState('');
  /** what was wrong with the move typed, in the position it was typed for */
  const [problem, setProblem] = useState<{ fen: string; text: string }>();
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const from = lastMove?.from;
  const to = lastMove?.to;
  const spoken = useMemo(() => describePosition(fen, from && to ? { from, to } : undefined, san), [fen, from, to, san]);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== 'm' || e.altKey || keyIsTaken(e)) return;
    if ((e.target as HTMLElement).closest?.('[role=dialog]')) return;
    e.preventDefault();
    field.current?.focus();
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const submit = () => {
    if (!text.trim()) return;
    const turn = fen.split(' ')[1];
    if (!onMove || (movable && movable !== 'both' && movable !== turn)) {
      setProblem({ fen, text: "You can't move here right now." });
      return;
    }
    const r = parseTyped(fen, text);
    if ('error' in r) {
      setProblem({ fen, text: r.error });
      return;
    }
    setProblem(undefined);
    setText('');
    onMove(r.uci);
  };
  const error = problem?.fen === fen ? problem.text : '';

  return (
    <div className="relative">
      <p className="sr-only" role="status">
        {spoken}
      </p>
      <form
        className="pointer-events-none absolute inset-x-0 top-1 z-20 review-short:top-auto review-short:bottom-2 mx-auto grid max-w-80 gap-1.5 rounded-xl border bg-card p-2 opacity-0 shadow-pop focus-within:pointer-events-auto focus-within:opacity-100"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center gap-2">
          <Input
            ref={field}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setProblem(undefined);
            }}
            onKeyDown={(e) => e.key === 'Escape' && field.current?.blur()}
            aria-label="Type a move"
            aria-describedby={`${id}-help`}
            aria-invalid={error ? true : undefined}
            placeholder="Type a move, such as Nf3"
            className="w-0 flex-1"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <Button type="submit">Play</Button>
        </div>
        <p id={`${id}-help`} className="sr-only">
          Such as Nf3, exd5, e8=Q or O-O. Enter plays it.
        </p>
        <p role="alert" className="text-xs text-destructive empty:hidden">
          {error}
        </p>
      </form>
    </div>
  );
}
