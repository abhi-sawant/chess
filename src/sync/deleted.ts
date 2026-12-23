// Deleted reviews and annotations, which the server keeps for 30 days (backend/src/Sync.php KEPT). Restoring makes them
// live again on the server; the sync then brings them to every device, this one included.
import type { ChessDB } from '../db/schema';
import type { CloudApi, DeletedItem, SyncKind } from './api';

export type DeletedKey = Pick<DeletedItem, 'kind' | 'key'>;

/** What was deleted on one day. */
export interface DeletedGroup {
  /** YYYY-MM-DD, local */
  day: string;
  /** a time of that day, to show it */
  at: string;
  items: DeletedKey[];
  kinds: Partial<Record<SyncKind, number>>;
}

const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** By day, latest first. `elsewhere`: how many belong to a game that is not here, where they would not show. */
export function groupDeleted(
  items: DeletedItem[],
  games: ReadonlySet<string>,
): { groups: DeletedGroup[]; elsewhere: number } {
  const groups = new Map<string, DeletedGroup>();
  let elsewhere = 0;
  for (const { kind, key, deletedAt } of items) {
    if (!games.has(key)) {
      elsewhere++;
      continue;
    }
    const day = dayOf(deletedAt);
    let g = groups.get(day);
    if (!g) groups.set(day, (g = { day, at: deletedAt, items: [], kinds: {} }));
    g.items.push({ kind, key });
    g.kinds[kind] = (g.kinds[kind] ?? 0) + 1;
  }
  return { groups: [...groups.values()].sort((a, b) => b.day.localeCompare(a.day)), elsewhere };
}

/** `off`: kinds this browser doesn't sync (choices.ts), which it could not show either. */
export async function loadDeleted(
  api: Pick<CloudApi, 'deleted'>,
  token: string,
  db: ChessDB,
  off: ReadonlySet<string>,
) {
  const items: DeletedItem[] = [];
  for (let after = 0, more = true; more;) {
    const page = await api.deleted(token, after);
    items.push(...page.items.filter((i) => !off.has(i.kind)));
    ({ cursor: after, more } = page);
  }
  const keys = [...new Set(items.map((i) => i.key))];
  return groupDeleted(items, new Set(await db.games.where('id').anyOf(keys).primaryKeys()));
}

const BATCH = 1000; // the server's limit

/** Returns how many were restored: one that was replaced or cleared meanwhile is not. */
export async function restoreDeleted(
  api: Pick<CloudApi, 'restore'>,
  token: string,
  items: DeletedKey[],
): Promise<number> {
  let n = 0;
  for (let i = 0; i < items.length; i += BATCH) n += (await api.restore(token, items.slice(i, i + BATCH))).restored;
  return n;
}
