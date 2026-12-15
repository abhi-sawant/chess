import { useEffect } from 'react';
import { applyUpdate, dismissOfflineReady, dismissUpdate, usePwa } from '../pwa/pwa';
import { useBulkReview } from '../review/bulkReview';
import Icon from './Icon';
import { Button } from '@/components/ui/button';

/** Bottom pill for service worker events: a new version waiting, or the app becoming available offline. */
export default function PwaPrompt() {
  const pwa = usePwa();
  const bulk = useBulkReview();
  const busy = bulk.status !== 'idle';

  useEffect(() => {
    if (!pwa.offlineReady) return;
    const t = setTimeout(dismissOfflineReady, 6000);
    return () => clearTimeout(t);
  }, [pwa.offlineReady]);

  if (pwa.needRefresh) {
    return (
      <div className="pwabar" role="status">
        <Icon name="retry" />
        <span>A new version is ready.{busy && <small>Reloading stops the bulk review in progress.</small>}</span>
        <Button variant="outline" className="rounded-full" onClick={dismissUpdate}>
          Later
        </Button>
        <Button className="rounded-full" onClick={applyUpdate}>
          Reload
        </Button>
      </div>
    );
  }
  if (pwa.offlineReady) {
    return (
      <div className="pwabar" role="status">
        <Icon name="check" />
        <span>Ready to work offline.</span>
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
