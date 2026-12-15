import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Top of a page: the h1 with a muted line under it, and the page's actions pushed to the right. */
export function PageHeader({
  title,
  sub,
  children,
  className,
}: {
  title: ReactNode;
  sub?: ReactNode;
  /** Actions: buttons, filters. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-end gap-4', className)}>
      <div>
        <h1>{title}</h1>
        {sub && <p className="mt-0.75 text-muted-foreground">{sub}</p>}
      </div>
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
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
