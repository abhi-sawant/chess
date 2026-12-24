import type { ReactNode } from 'react';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export interface ActiveFilter {
  /** the filter in words */
  text: string;
  clear: () => void;
  hint?: string;
}

/** A labelled field in the popover, whose fields sit in two columns. */
export const FilterRow = ({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) => (
  <div className={cn('grid min-w-0 content-start gap-1 [&_button[role=combobox]]:w-full', className)}>
    <span className="text-xs text-muted-foreground">{label}</span>
    {children}
  </div>
);

/**
 * Every filter of a page, behind one button, for a `PageHeader`. Those in use are counted on the button and follow it as
 * chips; a click on one removes it.
 */
export function FiltersPopover({
  active = [],
  onClear,
  children,
}: {
  active?: ActiveFilter[];
  onClear?: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="aria-expanded:bg-accent aria-expanded:text-primary">
            <Icon name="sliders" />
            Filters
            {active.length > 0 && (
              <span className="grid size-5 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums">
                {active.length}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={12}
          aria-label="Filters"
          className="grid max-h-(--radix-popover-content-available-height) w-104 max-w-[calc(100vw-24px)] gap-3 overflow-y-auto rounded-xl"
        >
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-3">{children}</div>
          {onClear && active.length > 0 && (
            <Button variant="link" className="justify-self-end" onClick={onClear}>
              Clear filters
            </Button>
          )}
        </PopoverContent>
      </Popover>
      {active.map(({ text, clear, hint = 'Remove this filter' }) => (
        <Button
          key={text}
          variant="outline"
          className="max-w-full min-w-0 shrink bg-accent text-primary sm:max-w-70"
          aria-label={`${text}. ${hint}`}
          title={hint}
          onClick={clear}
        >
          <span className="truncate">{text}</span>
          <Icon name="x" />
        </Button>
      ))}
    </>
  );
}
