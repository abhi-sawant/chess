// One sync run: pull what changed on the server, apply it, then push what changed here.
//
// Change detection is a diff, so the rest of the app needs no write hooks: syncMeta remembers, per item,
// the stamp this browser and the server last agreed on. A local stamp that differs (or a key missing
// from syncMeta) means "changed here"; a syncMeta key with no local row means "deleted here".
import type { ChessDB, SyncState } from '../db/schema';
import type { SyncApi, SyncKind, WireItem } from './api';
import { decode, encode } from './codec';
import { makeAdapters, type Adapter } from './kinds';

/** `chars`: base64 data received so far in this run's pull (≈ stored bytes × 4/3), for download ETAs. */
export interface SyncProgress {
  phase: 'pull' | 'push';
  done: number;
  total?: number;
  chars?: number;
}
export interface SyncResult {
  pulled: number;
  pushed: number;
  at: string;
}
export interface SyncDeps {
  db: ChessDB;
  api: SyncApi;
  userId: number;
  onProgress?: (p: SyncProgress) => void;
  /**
   * Kinds whose local data may have changed since the last run. Only these are diffed for the push, so an idle run
   * doesn't read every game key and stamp. Omit it (or reset the sync state) to diff everything.
   */
  kinds?: ReadonlySet<SyncKind>;
}

const MAX_BATCH_ITEMS = 800; // the server accepts 1000 by default
const MAX_BATCH_CHARS = 3_000_000; // base64 chars per push request (the server accepts 8 MB by default)
const READ_CHUNK = 50;
const CODEC_PARALLEL = 16; // items compressed or decompressed at once

/** Runs fn over items with at most `n` in flight, keeping the order of results. */
async function mapLimit<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array<R>(items.length);
  for (let i = 0; i < items.length; i += n) {
    const part = await Promise.all(items.slice(i, i + n).map(fn));
    part.forEach((r, k) => (out[i + k] = r));
  }
  return out;
}

export const metaId = (kind: SyncKind, key: string) => `${kind}:${key}`;

export async function loadSyncState(db: ChessDB): Promise<SyncState | undefined> {
  const row = await db.settings.get('syncState');
  return row?.key === 'syncState' ? row.value : undefined;
}

async function saveSyncState(db: ChessDB, s: SyncState) {
  await db.settings.put({ key: 'syncState', value: s });
}

/** Forgets what was synced (after sign-out or an account change). The next sync merges both sides. */
export async function resetSyncState(db: ChessDB) {
  await db.syncMeta.clear();
  await db.settings.delete('syncState');
}

async function metaFor(db: ChessDB, kind: SyncKind): Promise<Map<string, string>> {
  const prefix = `${kind}:`;
  const rows = await db.syncMeta.where('id').startsWith(prefix).toArray();
  return new Map(rows.map((r) => [r.id.slice(prefix.length), r.stamp]));
}

export async function runSync({ db, api, userId, onProgress, kinds }: SyncDeps): Promise<SyncResult> {
  const adapters = makeAdapters(db);
  let state = await loadSyncState(db);
  let diffAll = !kinds;
  if (!state || state.userId !== userId) {
    diffAll = true;
    await db.syncMeta.clear();
    state = { userId, epoch: 0, cursor: 0 };
    await saveSyncState(db, state);
  }

  // ---- pull
  let pulled = 0;
  let pulledChars = 0;
  for (;;) {
    const res = await api.pull(state.cursor, state.epoch);
    if (res.reset) {
      // new account, or the cloud copy was wiped: start over and merge
      diffAll = true;
      await db.syncMeta.clear();
      state = { ...state, epoch: res.epoch, cursor: 0 };
    }
    await applyRemote(db, adapters, res.items);
    pulled += res.items.length;
    for (const i of res.items) pulledChars += i.data?.length ?? 0;
    state = { ...state, cursor: res.cursor };
    await saveSyncState(db, state);
    onProgress?.({
      phase: 'pull',
      done: pulled,
      total: pulled + Math.max(0, res.head - res.cursor),
      chars: pulledChars,
    });
    if (!res.more) break;
  }

  // ---- push
  let pushed = 0;
  const pending: { adapter: Adapter; changed: string[]; deleted: string[]; meta: Map<string, string> }[] = [];
  for (const adapter of adapters) {
    if (!diffAll && !kinds!.has(adapter.kind)) continue;
    const local = await adapter.stamps();
    const meta = await metaFor(db, adapter.kind);
    const changed = [...local].filter(([k, s]) => meta.get(k) !== s).map(([k]) => k);
    const deleted = [...meta.keys()].filter((k) => !local.has(k));
    if (changed.length || deleted.length) pending.push({ adapter, changed, deleted, meta });
  }
  const total = pending.reduce((n, p) => n + p.changed.length + p.deleted.length, 0);

  let batch: WireItem[] = [];
  let chars = 0;
  const flush = async () => {
    if (!batch.length) return;
    const res = await api.push(state!.epoch, batch);
    await db.syncMeta.bulkPut(
      batch.filter((i) => !i.deleted).map((i) => ({ id: metaId(i.kind, i.key), stamp: i.stamp })),
    );
    await db.syncMeta.bulkDelete(batch.filter((i) => i.deleted).map((i) => metaId(i.kind, i.key)));
    // when nobody else pushed in between, our own items need not come back on the next pull
    if (res.cursor === state!.cursor + batch.length) state = { ...state!, cursor: res.cursor };
    await saveSyncState(db, state!);
    pushed += batch.length;
    onProgress?.({ phase: 'push', done: pushed, total });
    batch = [];
    chars = 0;
  };

  for (const { adapter, changed, deleted, meta } of pending) {
    for (const key of deleted) {
      batch.push({ kind: adapter.kind, key, stamp: meta.get(key)!, deleted: true, data: null });
      if (batch.length >= MAX_BATCH_ITEMS) await flush();
    }
    for (let i = 0; i < changed.length; i += READ_CHUNK) {
      const keys = changed.slice(i, i + READ_CHUNK);
      const values = await adapter.get(keys);
      // compress a few items at a time (the work is native), then batch them in order
      const encoded = await mapLimit(
        keys.filter((k) => values.has(k)), // a key missing here was deleted meanwhile; the next run sends the tombstone
        CODEC_PARALLEL,
        async (key) => {
          const v = values.get(key)!;
          return { key, v, data: await encode(await adapter.toWire(v)) };
        },
      );
      for (const { key, v, data } of encoded) {
        if (batch.length && chars + data.length > MAX_BATCH_CHARS) await flush();
        batch.push({ kind: adapter.kind, key, stamp: adapter.stampOf(v), deleted: false, data });
        chars += data.length;
        if (batch.length >= MAX_BATCH_ITEMS) await flush();
      }
    }
    await flush(); // keeps kinds in order on the server (runs before attempts)
  }

  const at = new Date().toISOString();
  state = { ...state, lastSyncedAt: at };
  await saveSyncState(db, state);
  return { pulled, pushed, at };
}

/** Applies pulled items, kind by kind in adapter order, resolving items changed on both sides. */
export async function applyRemote(db: ChessDB, adapters: Adapter[], items: WireItem[]) {
  for (const adapter of adapters) {
    // last occurrence of a key wins (a page can hold several versions only in theory, but be safe)
    const group = new Map<string, WireItem>();
    for (const it of items) if (it.kind === adapter.kind) group.set(it.key, it);
    if (!group.size) continue;

    const keys = [...group.keys()];
    const local = await adapter.get(keys);
    const metaRows = await db.syncMeta.bulkGet(keys.map((k) => metaId(adapter.kind, k)));
    const puts: { key: string; wire: unknown }[] = [];
    const removes: string[] = [];
    const metaPut: { id: string; stamp: string }[] = [];
    const metaDel: string[] = [];

    // decompress the items that will actually be stored a few at a time, before the (sequential) merge below
    const needed = keys.filter((k) => {
      const it = group.get(k)!;
      const lv = local.get(k);
      if (!it.deleted && adapter.wireStamp) return true;
      return !it.deleted && (lv === undefined ? undefined : adapter.stampOf(lv)) !== it.stamp;
    });
    const decoded = new Map<string, unknown>();
    (await mapLimit(needed, CODEC_PARALLEL, async (k) => [k, await decode(group.get(k)!.data!)] as const)).forEach(
      ([k, v]) => decoded.set(k, v),
    );

    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const item = group.get(key)!;
      const stamp = !item.deleted && adapter.wireStamp ? adapter.wireStamp(decoded.get(key)) : item.stamp;
      const id = metaId(adapter.kind, key);
      const lv = local.get(key);
      const localStamp = lv === undefined ? undefined : adapter.stampOf(lv);
      const dirty = localStamp !== metaRows[i]?.stamp;

      if (item.deleted) {
        // a local edit made after the last sync survives a remote delete (and is pushed again)
        if (lv !== undefined && !dirty) removes.push(key);
        metaDel.push(id);
        continue;
      }
      if (localStamp === stamp) {
        metaPut.push({ id, stamp });
        continue;
      }
      const wire = decoded.get(key);
      if (lv === undefined || !dirty) {
        puts.push({ key, wire });
      } else {
        const r = adapter.resolve(lv, wire);
        if (r === 'remote') puts.push({ key, wire });
        else if (r !== 'local') puts.push({ key, wire: r.merged });
        // 'local' or merged: the local stamp now differs from the server's, so it is pushed
      }
      metaPut.push({ id, stamp });
    }

    await adapter.put(puts);
    await adapter.remove(removes);
    await db.syncMeta.bulkPut(metaPut);
    await db.syncMeta.bulkDelete(metaDel);
  }
}
