// One sync run: pull what changed on the server, apply it, then push what changed here.
//
// Change detection is a diff, so the rest of the app needs no write hooks: syncMeta remembers, per item,
// the stamp this browser and the server last agreed on. A local stamp that differs (or a key missing
// from syncMeta) means "changed here"; a syncMeta key with no local row means "deleted here".
import type { ChessDB, SyncState } from '../db/schema';
import { ApiError, type SyncApi, type SyncKind, type WireItem } from './api';
import { decode, encode } from './codec';
import { knownTo, makeAdapters, type Adapter, type SyncScope } from './kinds';

/**
 * `chars`: base64 data received so far (≈ stored bytes × 4/3), for download ETAs. During a first download both it and
 * `done` include what earlier, interrupted runs brought.
 */
export interface SyncProgress {
  phase: 'pull' | 'push';
  done: number;
  total?: number;
  chars?: number;
}
export interface SyncResult {
  pulled: number;
  pushed: number;
  /** items the server refuses to store, by kind */
  rejected: Partial<Record<SyncKind, number>>;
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
  scope?: SyncScope;
  /** stops the run between two requests; what was done so far is kept */
  signal?: AbortSignal;
  /**
   * Items the server refused, with their stamp. They are not sent again until they change, so pass the same map to
   * every run.
   */
  rejected?: Map<string, string>;
}

/** What every version could store; a sync state without `known` (before 3.0.0) may have missed anything else. */
const KNOWN_AT_FIRST = ['setting:usernames', 'setting:puzzleRating'];
const MAX_BATCH_ITEMS = 800; // the server accepts 1000 by default
const MAX_BATCH_CHARS = 3_000_000; // base64 chars per push request (the server accepts 8 MB by default)
const READ_CHUNK = 50;
const PAGE_ITEMS = 1000; // most items per pull
const FIRST_PAGE = 150; // a pull starts small, so that the first games show soon, and grows while pages come in fast
const FAST_MS = 1500;
const SLOW_MS = 6000;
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
  const row = await db.syncState.get('account');
  if (!row) return undefined;
  const { id: _id, ...state } = row;
  return state;
}

async function saveSyncState(db: ChessDB, s: SyncState) {
  await db.syncState.put({ ...s, id: 'account' });
}

/**
 * Forgets what was synced (the cloud copy is gone). The next sync merges both sides. Which account the library was
 * synced with is kept, so that signing in to another one asks first (`mergeQuestion`).
 */
export async function resetSyncState(db: ChessDB) {
  const s = await loadSyncState(db);
  await db.syncMeta.clear();
  if (s) await saveSyncState(db, { userId: s.userId, epoch: 0, cursor: 0 });
}

/**
 * Forgets what was synced for these kinds (or that one setting) only, before deleting them from this browser alone:
 * the next sync then downloads them again instead of deleting them everywhere.
 */
export async function forgetSynced(db: ChessDB, kinds: readonly (SyncKind | 'setting:puzzleRating')[]) {
  await db.transaction('rw', db.syncMeta, db.syncState, async () => {
    for (const k of kinds)
      await db.syncMeta
        .where('id')
        .startsWith(k.includes(':') ? k : `${k}:`)
        .delete();
    const s = await loadSyncState(db);
    // no lastSyncedAt: what comes back counts as a first download (ui/FirstSyncDialog.tsx)
    if (s) await saveSyncState(db, { ...s, cursor: 0, lastSyncedAt: undefined, received: undefined });
  });
}

/** What is stored here, by kind. `setting`: the usernames and the puzzle rating, when there are any. */
export async function localItems(db: ChessDB): Promise<Partial<Record<SyncKind, number>>> {
  const [game, review, annotation, puzzleRun, puzzleAttempt, puzzleCard, openingDrill, repertoire, analysis] =
    await Promise.all(
      [
        db.games,
        db.reviews,
        db.annotations,
        db.puzzleRuns,
        db.puzzleAttempts,
        db.puzzleCards,
        db.openingDrills,
        db.repertoire,
        db.analyses,
      ].map((t) => t.count()),
    );
  const puzzleSet = await db.puzzleSets.count();
  const [names, rating] = await db.settings.bulkGet(['usernames', 'puzzleRating']);
  const setting = (names?.key === 'usernames' && names.value.length ? 1 : 0) + (rating ? 1 : 0);
  return {
    game,
    review,
    annotation,
    gameMark: await db.gameMarks.count(),
    puzzleRun,
    puzzleAttempt,
    puzzleCard,
    puzzleSet,
    openingDrill,
    repertoire,
    analysis,
    setting,
  };
}

const holdsItems = (kinds: Partial<Record<SyncKind, number>>) =>
  Object.entries(kinds).some(([k, n]) => k !== 'setting' && k !== 'pref' && n > 0);

/** The server does not want an item of this request, whatever happens to the others. */
const refusesItem = (e: unknown) =>
  e instanceof ApiError && (e.code === 'bad_item' || (e.status === 413 && e.code !== 'quota_exceeded'));

/** A server from before this version of the app: it takes none of these items, so there is no need to try each one. */
const refusesKind = (e: unknown) => e instanceof ApiError && e.code === 'bad_item' && /unknown kind/.test(e.message);

/**
 * Whether signing in must ask before it combines this browser's library with the account's: 'other' when the library
 * was last synced with a different account, 'both' when each side has data of its own. Settings alone count only in the
 * first case: those usernames are somebody else's. `remote` is undefined when the server could not say what it holds.
 */
export function mergeQuestion(
  userId: number,
  syncedWith: number | undefined,
  local: Partial<Record<SyncKind, number>>,
  remote: Partial<Record<SyncKind, number>> | undefined,
): 'other' | 'both' | null {
  if (syncedWith === userId) return null;
  if (syncedWith !== undefined) return Object.values(local).some((n) => n > 0) ? 'other' : null;
  if (!holdsItems(local)) return null;
  return !remote || holdsItems(remote) ? 'both' : null;
}

/** What changed here since the last sync: keys to upload and keys to delete on the server. */
async function localChanges(db: ChessDB, adapter: Adapter, rejected?: Map<string, string>) {
  const local = await adapter.stamps();
  const meta = await metaFor(db, adapter.kind);
  for (const id of rejected?.keys() ?? [])
    if (id.startsWith(`${adapter.kind}:`) && local.get(id.slice(adapter.kind.length + 1)) !== rejected!.get(id))
      rejected!.delete(id); // changed or gone since
  return {
    adapter,
    meta,
    changed: [...local]
      .filter(([k, s]) => meta.get(k) !== s && !rejected?.has(metaId(adapter.kind, k)))
      .map(([k]) => k),
    deleted: [...meta.keys()].filter((k) => !local.has(k)),
  };
}

/** How many local changes the server does not have yet. */
export async function countUnsynced(db: ChessDB, scope?: SyncScope): Promise<number> {
  let n = 0;
  for (const adapter of makeAdapters(db, scope)) {
    const { changed, deleted } = await localChanges(db, adapter);
    n += changed.length + deleted.length;
  }
  return n;
}

/** Whether the account has everything of this kind that is here, as it is now. */
export async function inAccount(db: ChessDB, userId: number, kind: SyncKind, scope?: SyncScope): Promise<boolean> {
  const adapter = makeAdapters(db, scope).find((a) => a.kind === kind);
  if (!adapter || scope?.off?.has(kind) || (await loadSyncState(db))?.userId !== userId) return false;
  return !(await localChanges(db, adapter)).changed.length;
}

async function metaFor(db: ChessDB, kind: SyncKind): Promise<Map<string, string>> {
  const prefix = `${kind}:`;
  const rows = await db.syncMeta.where('id').startsWith(prefix).toArray();
  return new Map(rows.map((r) => [r.id.slice(prefix.length), r.stamp]));
}

export async function runSync(deps: SyncDeps): Promise<SyncResult> {
  const { db, api, userId, onProgress, kinds, scope, signal, rejected = new Map<string, string>() } = deps;
  const goOn = () => {
    if (signal?.aborted) throw new Error('The sync was cancelled.');
  };
  const adapters = makeAdapters(db, scope);
  const known = knownTo(scope);
  let state = await loadSyncState(db);
  let diffAll = !kinds;
  if (!state || state.userId !== userId) {
    diffAll = true;
    await db.syncMeta.clear();
    state = { userId, epoch: 0, cursor: 0, known };
    await saveSyncState(db, state);
  }
  // An older version of the app skipped what it did not know, so pull everything once more. syncMeta stays: items
  // already here are recognised by their stamp and left alone. The same when something is turned on that this browser
  // left out (sync/choices.ts); its record is dropped when it is turned off, so that what is deleted here meanwhile
  // comes back instead of being deleted everywhere.
  const before = state.known ?? KNOWN_AT_FIRST;
  const added = known.filter((k) => !before.includes(k));
  // without `known` the record may hold any kind that is off now
  const dropped = (state.known ?? knownTo()).filter((k) => !known.includes(k));
  if (added.length || dropped.length) {
    await db.syncMeta.bulkDelete([...added, ...dropped].filter((k) => k.includes(':')));
    for (const k of dropped) if (!k.includes(':')) await db.syncMeta.where('id').startsWith(`${k}:`).delete();
    state = { ...state, known };
    if (added.length) state = { ...state, cursor: 0, received: undefined };
    await saveSyncState(db, state);
  }

  // ---- pull
  let pulled = 0;
  const pulledKinds = new Set(state.unsettled as SyncKind[] | undefined);
  const first = !state.lastSyncedAt;
  let got = (first && state.received) || { items: 0, chars: 0 };
  if (first) onProgress?.({ phase: 'pull', done: got.items, chars: got.chars });
  let limit = FIRST_PAGE;
  for (;;) {
    goOn();
    const asked = Date.now();
    const res = await api.pull(state.cursor, state.epoch, limit);
    if (res.reset) {
      // new account, or the cloud copy was wiped: start over and merge
      diffAll = true;
      await db.syncMeta.clear();
      state = { ...state, epoch: res.epoch, cursor: 0 };
      got = { items: 0, chars: 0 };
    }
    await applyRemote(db, adapters, res.items);
    pulled += res.items.length;
    for (const i of res.items) pulledKinds.add(i.kind);
    got = {
      items: got.items + res.items.length,
      chars: res.items.reduce((n, i) => n + (i.data?.length ?? 0), got.chars),
    };
    state = { ...state, cursor: res.cursor, received: first ? got : undefined, unsettled: [...pulledKinds] };
    await saveSyncState(db, state);
    onProgress?.({
      phase: 'pull',
      done: got.items,
      total: got.items + Math.max(0, res.head - res.cursor),
      chars: got.chars,
    });
    if (!res.more) break;
    const took = Date.now() - asked;
    if (took < FAST_MS) limit = Math.min(PAGE_ITEMS, limit * 2);
    else if (took > SLOW_MS) limit = Math.max(50, Math.round(limit / 2));
  }

  let settled = false;
  for (const adapter of adapters) if (pulledKinds.has(adapter.kind) && (await adapter.settle?.())) settled = true;
  state = { ...state, unsettled: undefined };

  // ---- push
  let pushed = 0;
  const pending: Awaited<ReturnType<typeof localChanges>>[] = [];
  for (const adapter of adapters) {
    if (!diffAll && !kinds!.has(adapter.kind) && !(settled && adapter.kind === 'setting')) continue;
    const changes = await localChanges(db, adapter, rejected);
    if (changes.changed.length || changes.deleted.length) pending.push(changes);
  }
  const total = pending.reduce((n, p) => n + p.changed.length + p.deleted.length, 0);
  if (total) onProgress?.({ phase: 'push', done: 0, total });

  let batch: WireItem[] = [];
  let chars = 0;
  /** Sends the items; when the server refuses one of them, finds it by halves and leaves it out. */
  const send = async (items: WireItem[]): Promise<void> => {
    goOn();
    let res;
    try {
      res = await api.push(state!.epoch, items);
    } catch (e) {
      if (!refusesItem(e)) throw e;
      // a batch holds one kind
      if (items.length === 1 || refusesKind(e)) {
        for (const i of items) rejected.set(metaId(i.kind, i.key), i.stamp);
        return;
      }
      const half = items.length >> 1;
      await send(items.slice(0, half));
      await send(items.slice(half));
      return;
    }
    await db.syncMeta.bulkPut(
      items.filter((i) => !i.deleted).map((i) => ({ id: metaId(i.kind, i.key), stamp: i.stamp })),
    );
    await db.syncMeta.bulkDelete(items.filter((i) => i.deleted).map((i) => metaId(i.kind, i.key)));
    // when nobody else pushed in between, our own items need not come back on the next pull
    if (res.cursor === state!.cursor + items.length) state = { ...state!, cursor: res.cursor };
    await saveSyncState(db, state!);
    pushed += items.length;
    onProgress?.({ phase: 'push', done: pushed, total });
  };
  const flush = async () => {
    if (batch.length) await send(batch);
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
  state = { ...state, lastSyncedAt: at, received: undefined };
  await saveSyncState(db, state);
  const refused: SyncResult['rejected'] = {};
  for (const id of rejected.keys()) {
    const kind = id.split(':')[0] as SyncKind;
    refused[kind] = (refused[kind] ?? 0) + 1;
  }
  return { pulled, pushed, rejected: refused, at };
}

/** Applies pulled items, kind by kind in adapter order, resolving items changed on both sides. */
export async function applyRemote(db: ChessDB, adapters: Adapter[], items: WireItem[]) {
  for (const adapter of adapters) {
    // last occurrence of a key wins (a page can hold several versions only in theory, but be safe)
    const group = new Map<string, WireItem>();
    for (const it of items) if (it.kind === adapter.kind && (adapter.knows?.(it.key) ?? true)) group.set(it.key, it);
    // keys only older apps use are folded into the rows they became, and never recorded: they are not ours to push
    const old = adapter.isOldKey ? [...group.values()].filter((it) => adapter.isOldKey!(it.key)) : [];
    for (const it of old) group.delete(it.key);
    const olds = await mapLimit(
      old.filter((it) => !it.deleted),
      CODEC_PARALLEL,
      (it) => decode(it.data!),
    );
    if (!group.size) {
      if (olds.length) await adapter.putOld!(olds);
      continue;
    }

    const keys = [...group.keys()];
    const local = await adapter.get(keys);
    const metaRows = await db.syncMeta.bulkGet(keys.map((k) => metaId(adapter.kind, k)));
    const agreed = new Map(keys.map((k, i) => [k, metaRows[i]?.stamp]));
    const puts: { key: string; wire: unknown }[] = [];
    const removes: string[] = [];
    const metaPut: { id: string; stamp: string }[] = [];
    const metaDel: string[] = [];

    // decompress the items that will actually be stored a few at a time, before the (sequential) merge below
    const needed = keys.filter((k) => {
      const it = group.get(k)!;
      const lv = local.get(k);
      if (it.deleted) return false;
      if (adapter.wireStamp) return true;
      return it.stamp !== agreed.get(k) && (lv === undefined ? undefined : adapter.stampOf(lv)) !== it.stamp;
    });
    const decoded = new Map<string, unknown>();
    (await mapLimit(needed, CODEC_PARALLEL, async (k) => [k, await decode(group.get(k)!.data!)] as const)).forEach(
      ([k, v]) => decoded.set(k, v),
    );

    for (const key of keys) {
      const item = group.get(key)!;
      const stamp = !item.deleted && adapter.wireStamp ? adapter.wireStamp(decoded.get(key), key) : item.stamp;
      const id = metaId(adapter.kind, key);
      const lv = local.get(key);
      const localStamp = lv === undefined ? undefined : adapter.stampOf(lv);
      const dirty = localStamp !== agreed.get(key);

      if (item.deleted) {
        // a local edit made after the last sync survives a remote delete (and is pushed again)
        if (lv !== undefined && !dirty) removes.push(key);
        metaDel.push(id);
        continue;
      }
      // the version both sides already agreed on: nothing new, and a local edit or delete since then is still to be sent
      if (stamp === agreed.get(key)) continue;
      if (localStamp === stamp) {
        metaPut.push({ id, stamp });
        continue;
      }
      const wire = decoded.get(key);
      if (lv === undefined || !dirty) {
        puts.push({ key, wire });
      } else {
        const r = adapter.resolve(lv, wire, key);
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
    if (olds.length) await adapter.putOld!(olds);
  }
}
