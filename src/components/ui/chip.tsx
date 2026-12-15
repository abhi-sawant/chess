import * as React from 'react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

const chipBase =
  'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3.25 text-xs font-medium whitespace-nowrap text-fg-2 no-underline transition-colors outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/25 disabled:pointer-events-none disabled:opacity-50 max-sm:h-9.5';
const chipOn = 'border-foreground bg-foreground text-card hover:bg-foreground';

/** Class string for a chip-looking element that is not a button (e.g. a `NavLink`). */
const chipClass = (active: boolean, className?: string) => cn(chipBase, active && chipOn, className);

/** Filter pill. `on` marks an active filter (filled dark). `asChild` wraps a router `Link`. */
function Chip({
  className,
  on: active = false,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & { on?: boolean; asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      data-slot="chip"
      data-on={active || undefined}
      className={cn(chipBase, active && chipOn, className)}
      {...props}
    />
  );
}

/** A native select that looks like a chip. Pass `<option>` children; `on` fills it when a filter is set. */
function ChipSelect({ className, on: active = false, ...props }: React.ComponentProps<'select'> & { on?: boolean }) {
  return (
    <select
      data-slot="chip-select"
      data-on={active || undefined}
      className={cn(
        'h-8 min-w-0 shrink-0 cursor-pointer appearance-none rounded-full border border-border bg-card bg-none pr-7.5 pl-3.25 text-xs font-medium text-fg-2 outline-none hover:bg-muted focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/20 max-sm:h-9.5',
        active && chipOn,
        className,
      )}
      {...props}
    />
  );
}

export { Chip, ChipSelect, chipClass };
