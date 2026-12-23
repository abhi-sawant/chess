import { useLocation } from 'react-router-dom';
import { useGamesCount } from '../gamesQuery';
import { showFirstSync, useSyncStatus } from '../sync/scheduler';
import { Button } from '@/components/ui/button';

const STATS = ['/', '/openings', '/insights'];

/** Above the stats pages while a hidden first download still brings games, and once when it is done. */
export default function DownloadNote() {
  const s = useSyncStatus();
  const { pathname } = useLocation();
  const fs = s.firstSync;
  if (!fs || fs.open || !fs.usage.kinds.game || !STATS.includes(pathname)) return null;
  if (!fs.finishedAt && s.progress?.phase === 'push') return null; // the games are here
  return <Note total={fs.usage.kinds.game} finished={!!fs.finishedAt} stopped={s.state !== 'syncing'} />;
}

function Note({ total, finished, stopped }: { total: number; finished: boolean; stopped: boolean }) {
  const here = Math.min(total, useGamesCount() ?? 0);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-2 text-sm tabular-nums">
      <span role={finished ? 'status' : undefined}>
        {finished
          ? 'The download is complete. These numbers now cover all your games.'
          : `${stopped ? 'Download stopped' : 'Still downloading'}: ${here.toLocaleString()} of ${total.toLocaleString()} games. These numbers will change.`}
      </span>
      <Button variant="outline" size="sm" onClick={() => showFirstSync(!finished)}>
        {finished ? 'Dismiss' : 'Details'}
      </Button>
    </div>
  );
}
