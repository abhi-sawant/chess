import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const tileVariants = cva('grid shrink-0 place-items-center transition-colors', {
  variants: {
    size: {
      md: 'size-10 rounded-xl',
      lg: 'size-11 rounded-xl',
      xl: 'size-11.5 rounded-xl [&_svg]:size-5',
    },
    tone: {
      muted: 'bg-muted text-muted-foreground',
      soft: 'bg-accent text-primary',
      solid: 'bg-primary text-primary-foreground',
      danger: 'bg-destructive/15 text-destructive',
      ok: 'bg-ok/15 text-ok',
    },
  },
  defaultVariants: { size: 'md', tone: 'muted' },
});

/** Rounded square that holds an icon (KPI cards, mode cards, empty states). */
function Tile({ className, size, tone, ...props }: React.ComponentProps<'span'> & VariantProps<typeof tileVariants>) {
  return <span data-slot="tile" className={cn(tileVariants({ size, tone }), className)} {...props} />;
}

export { Tile };
