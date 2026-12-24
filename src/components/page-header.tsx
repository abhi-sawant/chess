import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The one row at the top of a page: the h1, then the page's own controls, a short muted note, and actions on the right.
 * It wraps when it runs out of room. Below 960px the top bar shows the title, so the h1 is there for screen readers only.
 */
export function PageHeader({
  title,
  note,
  end,
  children,
  className,
}: {
  title: ReactNode;
  /** A few words worth knowing on this page, not a description of it. */
  note?: ReactNode;
  /** Pushed to the right: the page's action, a count. */
  end?: ReactNode;
  /** Filters and other controls, right after the title. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-wrap items-center gap-2 min-[961px]:min-h-10',
        // only the screen-reader title is left on small screens: take no room there
        'max-[960px]:has-[>h1:only-child]:sr-only',
        className,
      )}
    >
      <h1 className="mr-2 whitespace-nowrap max-[960px]:sr-only">{title}</h1>
      {children}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {end && <div className="ml-auto flex flex-wrap items-center gap-2">{end}</div>}
    </div>
  );
}

/** Centered "nothing here" block: a heading, a muted line and optionally actions. */
export function EmptyState({
  title,
  children,
  actions,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('px-4 py-14 text-center', className)}>
      <h2 className="text-lg">{title}</h2>
      {children && <p className="text-sm text-muted-foreground">{children}</p>}
      {actions && <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2.5">{actions}</div>}
    </div>
  );
}
