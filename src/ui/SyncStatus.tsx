import { Link } from 'react-router-dom';
import { useAccount } from '../sync/account';
import { useSyncStatus } from '../sync/scheduler';
import { timeAgo } from './AccountCard';
import Icon from './Icon';

/** Small topbar indicator, shown only when signed in to sync. Links to the account settings. */
export default function SyncStatus() {
  const account = useAccount();
  const s = useSyncStatus();
  if (!account) return null;
  const title = s.state === 'syncing' ? 'Syncing with your account…'
    : s.state === 'error' ? `Sync failed: ${s.error}`
      : `Synced ${timeAgo(s.lastSyncedAt)} · ${account.email}`;
  return (
    <Link to="/settings#account" className={`iconbtn syncstat ${s.state}`} title={title} aria-label={title}>
      <Icon name={s.state === 'error' ? 'cloudoff' : 'cloud'} />
    </Link>
  );
}
