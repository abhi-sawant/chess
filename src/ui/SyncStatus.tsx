import { Button } from '@/components/ui/button';
import { Link } from 'react-router-dom';
import { useAccount } from '../sync/account';
import { downloadFraction } from '../sync/eta';
import { showFirstSync, useSyncStatus } from '../sync/scheduler';
import { syncLine } from './syncText';
import Icon from './Icon';
import { cn } from '@/lib/utils';

/** Small sync indicator (sidebar foot, or the top bar on small screens), shown when signed in, or when sync stopped by itself (`notice`). Links to the account settings. */
export default function SyncStatus() {
  const account = useAccount();
  const s = useSyncStatus();
  if (!account)
    return s.notice ? (
      <Button
        asChild
        variant="outline"
        className="h-10 gap-1.5 rounded-xl px-2.5 font-semibold text-destructive hover:text-destructive"
      >
        <Link
          to="/settings#account"
          title={`Signed out, sync is off. ${s.notice}`}
          aria-label="Signed out, sync is off"
        >
          <Icon name="cloudoff" />
          Sync off
        </Link>
      </Button>
    ) : null;
  const stopped = s.state === 'error' || s.state === 'offline';
  // a hidden first download: show its progress and reopen the dialog
  const fs = s.firstSync;
  if (fs && !fs.open && !fs.finishedAt) {
    const pct = Math.min(99, Math.round(downloadFraction(fs.usage, s.progress) * 100));
    const label = stopped
      ? `${s.progress?.phase === 'push' ? 'Upload' : 'Download'} stopped: ${s.error}`
      : `Downloading your data · ${pct}%`;
    return (
      <Button
        variant="outline"
        className={cn(
          'h-10 gap-1.5 rounded-xl px-3 font-semibold tabular-nums',
          s.state === 'syncing' && 'text-primary',
          s.state === 'error' && 'text-destructive',
        )}
        onClick={() => showFirstSync(true)}
        title={label}
        aria-label={label}
      >
        <Icon name={stopped ? 'cloudoff' : 'cloud'} />
        <span>{stopped ? 'Stopped' : `${pct}%`}</span>
      </Button>
    );
  }
  const title =
    s.state === 'syncing' ? 'Syncing with your account…' : `${syncLine(s, navigator.onLine)} · ${account.email}`;
  return (
    <Button
      asChild
      variant="outline"
      size="icon"
      className={cn(s.state === 'syncing' && 'text-primary', s.state === 'error' && 'text-destructive')}
    >
      <Link to="/settings#account" title={title} aria-label={title}>
        <Icon name={stopped ? 'cloudoff' : 'cloud'} />
      </Link>
    </Button>
  );
}
