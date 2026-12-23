import { lazy, Suspense, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { canSync, getNewGames, newLosses, useSyncedAccounts } from '../import/newGames';
import { useImport } from '../import/runner';
import { useBulkReview } from '../review/bulkReview';
import { useUiPrefs } from '../review/uiPrefs';
import Icon from './Icon';
import { PLATFORM_LABEL } from './reviewQueue';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

// not part of the first screen's download
const BulkReviewDialog = lazy(() => import('../review/BulkReviewDialog'));

/** After a sync that brought recent losses: the review of them is one click away. Gone once they are queued or done. */
export function ReviewNewLosses() {
  const { running, summary } = useImport();
  const [ids, setIds] = useState<string[] | null>(null);
  const bulk = useBulkReview();
  const found = useLiveQuery(async () => ({ summary, ids: await newLosses(summary) }), [summary]);
  // the queue is changed in place, so this is read on every render
  const queued = new Set([...bulk.queue, ...Object.keys(bulk.active)]);
  const losses = !running && found?.summary === summary ? (found?.ids.filter((id) => !queued.has(id)) ?? []) : [];
  return (
    <>
      {losses.length > 0 && (
        <Button onClick={() => setIds(losses)}>
          <Icon name="cpu" />
          Review {losses.length.toLocaleString()} new {losses.length === 1 ? 'loss' : 'losses'}
        </Button>
      )}
      {ids && (
        <Suspense fallback={null}>
          <BulkReviewDialog ids={ids} onClose={() => setIds(null)} />
        </Suspense>
      )}
    </>
  );
}

/** Syncs every account that was synced before; until there is one it leads to the Import page. */
export default function GetNewGames() {
  const accounts = useSyncedAccounts();
  const [{ lichessToken }] = useUiPrefs();
  const { running, task } = useImport();
  const ready = accounts?.filter((a) => canSync(a, lichessToken)) ?? [];
  const icon = running && task === 'all' ? <Spinner /> : <Icon name="retry" />;
  return (
    <>
      <ReviewNewLosses />
      {accounts && !ready.length ? (
        <Button asChild variant="outline">
          <Link to="/import">
            {icon}
            Get new games
          </Link>
        </Button>
      ) : (
        <Button
          variant="outline"
          disabled={!accounts || running}
          onClick={() => void getNewGames()}
          title={`Sync ${ready.map((a) => `${a.name} (${PLATFORM_LABEL[a.platform]})`).join(', ')}`}
        >
          {icon}
          Get new games
        </Button>
      )}
    </>
  );
}
