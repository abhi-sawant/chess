// The words for the account sync that several places share.
import type { SyncKind } from '../sync/api';
import type { SyncStatus } from '../sync/scheduler';
import { timeAgo } from './timeAgo';

const KIND_LABEL: [SyncKind, string, string][] = [
  ['game', 'game', 'games'],
  ['review', 'review', 'reviews'],
  ['annotation', 'annotated game', 'annotated games'],
  ['gameMark', 'starred game or lesson', 'starred games and lessons'],
  ['puzzleAttempt', 'puzzle result', 'puzzle results'],
  ['puzzleRun', 'puzzle run', 'puzzle runs'],
  ['puzzleCard', 'puzzle on repeat', 'puzzles on repeat'],
  ['puzzleSet', 'puzzle set', 'puzzle sets'],
  ['openingDrill', 'practised opening line', 'practised opening lines'],
  ['repertoire', 'repertoire move', 'repertoire moves'],
  ['analysis', 'saved analysis', 'saved analyses'],
];

/** "2,423 games · 100 reviews", or "" when there is nothing (settings don't count). */
export function describeKinds(kinds: Partial<Record<SyncKind, number>>): string {
  return KIND_LABEL.flatMap(([kind, one, many]) => {
    const n = kinds[kind] ?? 0;
    return n ? [`${n.toLocaleString()} ${n === 1 ? one : many}`] : [];
  }).join(' · ');
}

const lastSynced = (at?: string) => (at ? `last synced ${timeAgo(at)}` : 'not synced yet');

/** One line for a sync that is not running. `online` is what the browser says about the connection. */
export function syncLine(
  s: Pick<SyncStatus, 'state' | 'error' | 'lastSyncedAt' | 'rejected'>,
  online: boolean,
): string {
  if (s.state === 'offline')
    return `${online ? 'The sync server can’t be reached' : 'Offline'}, ${lastSynced(s.lastSyncedAt)}, will retry`;
  if (s.state === 'error') return `Sync failed: ${(s.error ?? '').replace(/\.$/, '')}, ${lastSynced(s.lastSyncedAt)}`;
  const line = lastSynced(s.lastSyncedAt);
  const refused = s.rejected && Object.keys(s.rejected).length ? describeKinds(s.rejected) || 'some settings' : '';
  return line[0].toUpperCase() + line.slice(1) + (refused && `. Not accepted by the server: ${refused}`);
}
