import { useEffect } from 'react';
import { applyUpdate, dismissOfflineReady, dismissUpdate, usePwa } from '../pwa/pwa';
import { useBulkReview } from '../review/bulkReview';
import Icon from './Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const BAR = cn(
  'fixed bottom-[calc(16px+env(safe-area-inset-bottom))] left-1/2 z-70 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3',
  'rounded-full border border-border bg-card py-2 pr-2 pl-4 shadow-pop',
  'animate-in duration-200 fade-in slide-in-from-bottom-2 motion-reduce:animate-none',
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

  if (pwa.needRefresh || pwa.updated) {
    return (
      <div className={BAR} role="status">
        <Icon name="retry" className="flex-none text-primary" />
        <span className="grid font-medium">
          {pwa.updated ? 'Updated in another tab. Reload when ready.' : 'A new version is ready.'}
          {busy && (
            <small className="font-normal text-muted-foreground">Reloading stops the bulk review in progress.</small>
          )}
        </span>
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
        <span className="grid font-medium">Ready to work offline.</span>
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
