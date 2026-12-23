import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * A row of joined buttons that scrolls sideways inside itself when it is wider than the page, with the active one
 * brought into view.
 */
export function ScrollRow({
  active,
  className,
  children,
}: {
  active: string;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const on = el?.querySelector('[aria-pressed="true"], [aria-current="page"]');
    if (!el || !on) return;
    const show = () => {
      const b = el.getBoundingClientRect();
      const c = on.getBoundingClientRect();
      if (c.left < b.left || c.right > b.right) el.scrollLeft += c.left - b.left - (b.width - c.width) / 2;
    };
    // again when the row changes width
    const seen = new ResizeObserver(show);
    seen.observe(el);
    return () => seen.disconnect();
  }, [active]);
  return (
    <div
      ref={box}
      className={cn(
        '-my-1 max-w-full overflow-x-auto py-1 [&>*]:max-w-none [&>*]:flex-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {children}
    </div>
  );
}
