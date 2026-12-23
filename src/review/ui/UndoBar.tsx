import { useEffect, useEffectEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const UNDO_MS = 10_000;

/** Bottom pill after something was cleared or deleted: Undo for a few seconds, then it goes away (`onDone`). */
export default function UndoBar({
  label,
  onUndo,
  onDone,
  busy,
  className,
}: {
  label: string;
  onUndo: () => void;
  onDone: () => void;
  /** it is being undone */
  busy?: boolean;
  className?: string;
}) {
  const done = useEffectEvent(onDone);
  useEffect(() => {
    const h = setTimeout(() => done(), UNDO_MS);
    return () => clearTimeout(h);
  }, []);
  return (
    <div
      role="status"
      // Space and Enter press the button, not the board's shortcuts
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(
        'fixed bottom-[calc(16px+env(safe-area-inset-bottom))] left-1/2 z-80 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 animate-in items-center gap-3 rounded-full border border-border bg-card py-2 pr-2 pl-4 text-sm font-medium shadow-pop duration-200 fade-in slide-in-from-bottom-2 motion-reduce:animate-none',
        className,
      )}
    >
      {label}
      <Button className="rounded-full" disabled={busy} onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}
