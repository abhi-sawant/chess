// Runs account sync in the background, outside React (like review/bulkReview.ts): shortly after local
// changes, on start, every few minutes while the tab is visible and when the connection comes back.
// Does nothing while signed out.
import Dexie from 'dexie';
import { useSyncExternalStore } from 'react';
import { db } from '../db/schema';
import { getAccount, setAccount, subscribeAccount } from './account';
import { api, ApiError, syncApi, type SyncKind, type Usage } from './api';
import { loadSyncState, resetSyncState, runSync, type SyncProgress } from './engine';
import { connectionMbps, estimateSeconds } from './eta';

export interface SyncStatus {
  state: 'off' | 'idle' | 'syncing' | 'error';
  lastSyncedAt?: string;
  progress?: SyncProgress;
  error?: string;
  /** why the account was signed out, shown once in Settings */
  notice?: string;
  /** a large first download into this browser, shown in ui/FirstSyncDialog.tsx */
  firstSync?: FirstSync;
}

export interface FirstSync {
  /** what the cloud copy holds, from /me just before the download starts */
  usage: Usage;
  /** connection speed when it started (browsers keep revising theirs) and the up-front estimate from it */
  mbps: number;
  estimate: number;
  startedAt: number;
  finishedAt?: number;
  /** false once the user hides the dialog; the download carries on */
  open: boolean;
}

/** A first download smaller than this finishes in a blink: no dialog, just the top-bar indicator. */
export const FIRST_SYNC_MIN_ITEMS = 300;

const AFTER_CHANGE_MS = 15_000;
const PERIOD_MS = 5 * 60_000;
const WATCHED = /\/(games|reviews|annotations|settings|puzzleAttempts|puzzleRuns|openingDrills)\//;
/** Which sync kind each watched table feeds. */
const KIND_OF: Record<string, SyncKind> = {
  games: 'game',
  reviews: 'review',
  annotations: 'annotation',
  settings: 'setting',
  puzzleAttempts: 'puzzleAttempt',
  puzzleRuns: 'puzzleRun',
  openingDrills: 'openingDrill',
};
/**
 * Kinds written locally since the last successful run. Only these are diffed for the push (diffing 50k game keys
 * every few minutes for nothing is wasted work). Everything is dirty at start, as nothing is known yet.
 */
const dirty = new Set<SyncKind>(Object.values(KIND_OF));

let status: SyncStatus = { state: getAccount() ? 'idle' : 'off' };
const subs = new Set<() => void>();
let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let quietUntil = 0;
let started = false;

function set(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  for (const s of [...subs]) s();
}

export function getSyncStatus() {
  return status;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    getSyncStatus,
    getSyncStatus,
  );
}

/** Syncs now (or joins the run in progress, then runs once more). */
export function syncNow(): Promise<void> {
  if (!getAccount()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let retries = 0;
    do {
      again = false;
      let taken = new Set<SyncKind>();
      const account = getAccount();
      if (!account) break;
      set({ state: 'syncing', progress: undefined, error: undefined });
      try {
        await prepareFirstSync(account.token, account.userId);
        // taken before the run: a write that lands during it stays dirty for the next one
        taken = new Set(dirty);
        dirty.clear();
        const r = await runSync({
          kinds: taken,
          db,
          api: syncApi(account.token),
          userId: account.userId,
          onProgress: (progress) => set({ progress }),
        });
        set({
          state: 'idle',
          lastSyncedAt: r.at,
          progress: undefined,
          firstSync: status.firstSync && { ...status.firstSync, finishedAt: status.firstSync.finishedAt ?? Date.now() },
        });
      } catch (e) {
        taken.forEach((k) => dirty.add(k)); // the run did not finish: nothing it covered is known to be pushed
        const err = e instanceof ApiError ? e : null;
        if (err?.status === 401) {
          await forget('Your sign-in expired or was removed. Sign in again to keep syncing.');
          break;
        }
        if (err?.code === 'epoch_changed' && retries++ < 1) {
          again = true;
          continue;
        }
        set({ state: 'error', progress: undefined, error: (e as Error).message || 'Sync failed.' });
      }
    } while (again);
  })().finally(() => {
    running = null;
    quietUntil = Date.now() + 2000; // our own writes during the run are not "local changes"
  });
  return running;
}

/** Resolves when no run is still downloading: a delete made meanwhile would miss the games yet to come. */
export async function downloadsDone() {
  while (status.state === 'syncing' && status.progress?.phase !== 'push') await new Promise((r) => setTimeout(r, 200));
}

/** Before this browser's first completed sync for the account, sizes the download so a large one can be shown. */
async function prepareFirstSync(token: string, userId: number) {
  if (status.firstSync && !status.firstSync.finishedAt) return; // a retry of the same first download
  const s = await loadSyncState(db);
  if (s?.userId === userId && s.lastSyncedAt) return;
  const me = await api.me(token).catch(() => null);
  if (!me) return;
  const items = Object.values(me.usage.kinds).reduce((a, n) => a + (n ?? 0), 0);
  if (items < FIRST_SYNC_MIN_ITEMS) return;
  const mbps = connectionMbps();
  set({
    firstSync: { usage: me.usage, mbps, estimate: estimateSeconds(me.usage, mbps), startedAt: Date.now(), open: true },
  });
}

/** Hides the first-sync dialog (the download continues), or reopens it from the top bar. */
export function showFirstSync(open: boolean) {
  if (!status.firstSync) return;
  // closing a finished download forgets it
  set({ firstSync: !open && status.firstSync.finishedAt ? undefined : { ...status.firstSync, open } });
}

/** Schedules a sync in `ms` unless one is already scheduled sooner (never postponed, so a stream of
 * changes, e.g. a bulk review, still syncs every AFTER_CHANGE_MS). */
export function scheduleSync(ms: number) {
  if (!getAccount() || timer) return;
  timer = setTimeout(() => {
    timer = null;
    void syncNow();
  }, ms);
}

/** Installs the triggers. Called once from main.tsx. */
export function startSync() {
  if (started || typeof window === 'undefined') return;
  started = true;
  Dexie.on('storagemutated', (parts) => {
    let watched = false;
    for (const k of Object.keys(parts)) {
      const t = WATCHED.exec(k)?.[1];
      if (t) {
        dirty.add(KIND_OF[t]);
        watched = true;
      }
    }
    if (watched && !running && Date.now() >= quietUntil) scheduleSync(AFTER_CHANGE_MS);
  });
  window.addEventListener('online', () => scheduleSync(1000));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const last = status.lastSyncedAt ? Date.parse(status.lastSyncedAt) : 0;
    if (Date.now() - last > PERIOD_MS) scheduleSync(1000);
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') scheduleSync(0);
  }, PERIOD_MS);
  subscribeAccount(() => {
    if (getAccount()) {
      if (status.state === 'off') set({ state: 'idle' });
      scheduleSync(0);
    } else set({ state: 'off', progress: undefined, error: undefined, firstSync: undefined });
  });
  void loadSyncState(db).then((s) => {
    if (s?.lastSyncedAt) set({ lastSyncedAt: s.lastSyncedAt });
  });
  scheduleSync(1500);
}

/** Signs out locally and forgets sync state. Local data stays. */
async function forget(notice?: string) {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  setAccount(null);
  await resetSyncState(db);
  set({ state: 'off', lastSyncedAt: undefined, progress: undefined, error: undefined, notice, firstSync: undefined });
}

// ---- account actions used by the Settings page

export async function signIn(email: string, code: string) {
  const r = await api.verify(email, code);
  set({ notice: undefined });
  setAccount({ token: r.token, email: r.user.email, userId: r.user.id }); // the account listener starts a sync
}

export async function signOut() {
  const a = getAccount();
  if (running) await running.catch(() => undefined);
  if (a) await api.logout(a.token).catch(() => undefined);
  await forget();
}

/** Deletes the cloud copy and signs this browser out (otherwise it would upload everything again). */
export async function wipeCloud() {
  const a = getAccount();
  if (!a) return;
  if (running) await running.catch(() => undefined);
  await api.wipe(a.token);
  await api.logout(a.token).catch(() => undefined);
  await forget();
}

export async function deleteAccount() {
  const a = getAccount();
  if (!a) return;
  if (running) await running.catch(() => undefined);
  await api.deleteAccount(a.token);
  await forget();
}
