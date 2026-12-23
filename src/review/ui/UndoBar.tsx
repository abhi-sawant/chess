import { useEffect, useEffectEvent } from 'react';
import { Button } from '@/components/ui/button';

const UNDO_MS = 10_000;

/** Bottom pill after something was cleared or deleted: Undo for a few seconds, then it goes away (`onDone`). */
export default function UndoBar({ label, onUndo, onDone }: { label: string; onUndo: () => void; onDone: () => void }) {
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
      className="fixed bottom-[calc(16px+env(safe-area-inset-bottom))] left-1/2 z-80 flex max-w-[calc(100vw-24px)] -translate-x-1/2 animate-in items-center gap-3 rounded-full border border-border bg-card py-2 pr-2 pl-4 text-sm font-medium shadow-pop duration-200 fade-in slide-in-from-bottom-2 motion-reduce:animate-none"
    >
      {label}
      <Button className="rounded-full" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}
