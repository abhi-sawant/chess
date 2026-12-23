import { useEffect } from 'react';
import { CHANGELOG_URL, applyUpdate, dismissOfflineReady, dismissUpdate, usePwa } from '../pwa/pwa';
import { useBulkReview } from '../review/bulkReview';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const BAR = cn(
  'fixed bottom-[calc(16px+env(safe-area-inset-bottom))] left-1/2 z-70 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3',
  'rounded-full border border-border bg-card py-2 pr-2 pl-4 shadow-pop',
  'animate-in duration-200 fade-in slide-in-from-bottom-2 motion-reduce:animate-none',
  // phones: the full width, with the buttons on a row of their own
  'max-sm:right-3 max-sm:left-3 max-sm:max-w-none max-sm:translate-x-0 max-sm:rounded-2xl max-sm:p-3',
);

/** Bottom pill for service worker events: a new version waiting, one started from another tab, or the app becoming available offline. */
export default function PwaPrompt() {
  const pwa = usePwa();
  const bulk = useBulkReview();
  const busy = bulk.status !== 'idle';

  useEffect(() => {
    if (!pwa.offlineReady) return;
    const t = setTimeout(dismissOfflineReady, 6000);
    return () => clearTimeout(t);
  }, [pwa.offlineReady]);

  if ((pwa.needRefresh || pwa.updated) && !pwa.later) {
    return (
      <div className={cn(BAR, 'max-sm:flex-wrap')} role="status">
        <Icon name="retry" className="flex-none text-primary" />
        <span className="grid min-w-0 flex-1 font-medium max-sm:basis-[calc(100%-2.5rem)]">
          {pwa.updated ? 'Updated in another tab. Reload when ready.' : 'A new version is ready.'}
          {busy && (
            <small className="font-normal text-muted-foreground">Reloading stops the bulk review in progress.</small>
          )}
        </span>
        <a href={CHANGELOG_URL} target="_blank" rel="noreferrer" className="whitespace-nowrap max-sm:mr-auto">
          What's new
        </a>
        <Button variant="outline" className="rounded-full" onClick={dismissUpdate}>
          Later
        </Button>
        <Button className="rounded-full" onClick={() => void applyUpdate()}>
          Reload
        </Button>
      </div>
    );
  }
  if (pwa.offlineReady) {
    return (
      <div className={BAR} role="status">
        <Icon name="check" className="flex-none text-primary" />
        <span className="grid flex-1 font-medium">Ready to work offline.</span>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full"
          onClick={dismissOfflineReady}
          aria-label="Dismiss"
        >
          <Icon name="x" />
        </Button>
      </div>
    );
  }
  return null;
}
