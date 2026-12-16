import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Decorative: say what is loading in text next to it. Holds still with reduced motion. */
function Spinner({ className, ...props }: React.ComponentProps<'svg'>) {
  return <LoaderCircle aria-hidden className={cn('size-4 motion-safe:animate-spin', className)} {...props} />;
}

export { Spinner };
