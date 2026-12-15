import * as React from 'react';
import { Select as SelectPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Radix Select rejects '' as an item value, but filters use '' for "no filter". Map it to a sentinel.
const EMPTY = '__empty__';
const toRadix = (v: string) => (v === '' ? EMPTY : v);
const fromRadix = (v: string) => (v === EMPTY ? '' : v);

type ChipSelectProps = {
  value: string;
  onValueChange: (value: string) => void;
  /** Fills the chip dark when a filter is set. */
  on?: boolean;
  className?: string;
  'aria-label'?: string;
  /** `ChipSelectItem` children. */
  children: React.ReactNode;
};

/** A shadcn Select that looks like a filter chip. */
function ChipSelect({ value, onValueChange, on: active = false, className, children, ...rest }: ChipSelectProps) {
  return (
    <Select value={toRadix(value)} onValueChange={(v) => onValueChange(fromRadix(v))}>
      <SelectTrigger
        data-on={active || undefined}
        aria-label={rest['aria-label']}
        className={cn(
          'h-8 shrink-0 cursor-pointer gap-1.5 rounded-full border-border px-3.25 text-xs font-medium text-fg-2 hover:bg-muted max-sm:h-9.5',
          active &&
            'border-foreground bg-foreground text-card hover:bg-foreground [&_svg:not([class*="text-"])]:text-card',
          className,
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start" className="min-w-(--radix-select-trigger-width)">
        {children}
      </SelectContent>
    </Select>
  );
}

function ChipSelectItem({ value, ...props }: React.ComponentProps<typeof SelectPrimitive.Item>) {
  return <SelectItem value={toRadix(value)} className="text-xs" {...props} />;
}

export { ChipSelect, ChipSelectItem };
