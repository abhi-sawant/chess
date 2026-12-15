import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * The app's surface: white panel, 1px line, 16px radius, soft shadow. `flush` drops the padding so a table can run
 * edge to edge (the card clips it); a CardHeader inside a flush card pads itself. The legacy `card` / `flush` class
 * names stay on it only because styles.css still styles table cells inside `.card.flush`; drop them with that rule.
 */
function Card({ className, flush = false, ...props }: React.ComponentProps<'div'> & { flush?: boolean }) {
  return (
    <div
      data-slot="card"
      data-flush={flush || undefined}
      className={cn(
        'card group/card min-w-0 rounded-2xl border bg-card px-5 py-4.5 text-card-foreground shadow-card max-sm:p-4',
        flush && 'flush overflow-hidden p-0 max-sm:p-0',
        className,
      )}
      {...props}
    />
  );
}

/** Title row of a card: a heading on the left, optional actions on the right, wrapping on narrow screens. */
function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        'mb-3 flex flex-wrap items-center justify-between gap-3 group-data-[flush]/card:px-5 group-data-[flush]/card:pt-4 [&_h2]:m-0 [&_p]:text-sm [&_p]:text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return <h2 data-slot="card-title" className={cn('m-0', className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={className} {...props} />;
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent };
