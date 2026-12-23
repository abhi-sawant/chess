import * as React from 'react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

const chipBase =
  'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.25 text-xs font-medium whitespace-nowrap text-fg-2 no-underline transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 max-sm:h-9.5';
const chipOn = 'border-foreground bg-foreground text-card hover:bg-foreground';

/** Filter pill. `on` marks an active filter (filled dark, `aria-pressed`). `asChild` wraps a router `Link`. */
function Chip({
  className,
  on: pressed,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & { on?: boolean; asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button';
  const active = !!pressed;
  return (
    <Comp
      data-slot="chip"
      data-on={active || undefined}
      aria-pressed={asChild ? undefined : pressed}
      className={cn(chipBase, active && chipOn, className)}
      {...props}
    />
  );
}

export { Chip };
