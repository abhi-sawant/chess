import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

/**
 * Joins `Button`s into one bordered unit (shadcn ButtonGroup). The buttons share their borders and only the outer
 * corners stay round. Use it for a row of related choices.
 */
function ButtonGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="group"
      data-slot="button-group"
      className={cn(
        'inline-flex w-fit max-w-full shrink-0 flex-wrap items-stretch min-[961px]:max-[60rem]:shrink [&>*]:focus-visible:relative [&>*]:focus-visible:z-10',
        '[&>*:not(:first-child)]:-ml-px [&>*:not(:first-child)]:rounded-l-none',
        '[&>*:not(:last-child)]:rounded-r-none',
        className,
      )}
      {...props}
    />
  );
}

/** One choice in a `ButtonGroup`. `active` marks the current one (green tint; `aria-pressed`, or `aria-current` around a link). */
function ButtonGroupItem({
  active = false,
  asChild,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'> & { active?: boolean }) {
  return (
    <Button
      variant="outline"
      size="default"
      asChild={asChild}
      aria-pressed={asChild ? undefined : active}
      aria-current={asChild && active ? 'page' : undefined}
      className={cn('font-normal', active && 'bg-accent font-semibold text-primary hover:bg-accent', className)}
      {...props}
    />
  );
}

export { ButtonGroup, ButtonGroupItem };
