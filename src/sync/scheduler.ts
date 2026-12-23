// Runs account sync in the background, outside React (like review/bulkReview.ts): shortly after local
// changes, on start, every few minutes while the tab is visible and when the connection comes back.
// Does nothing while signed out. `createScheduler` takes everything it touches, so tests run it with fakes;
// the app uses the one instance at the end of this file.
import Dexie from 'dexie';
import { useSyncExternalStore } from 'react';
import { db as appDb, type ChessDB } from '../db/schema';
import {
  getAccount,
  getSignedOutNotice,
  setAccount,
  setSignedOutNotice,
  subscribeAccount,
  type Account,
} from './account';
import { api as httpApi, ApiError, syncApi, type AccountApi, type SyncKind, type SyncApi, type Usage } from './api';
import {
  countUnsynced,
  loadSyncState,
  localItems,
  mergeQuestion,
  resetSyncState,
  runSync,
  type SyncProgress,
} from './engine';
import { kindsOff, onChoice } from './choices';
import { connectionMbps, downloadChars, estimateSeconds } from './eta';
import type { SyncScope } from './kinds';
import { onPrefChange } from './prefEvents';
import { SYNCED_PREFS } from './prefs';

export interface SyncStatus {
  /** 'offline': the server could not be reached. It is tried again, and nothing is wrong with the data. */
  state: 'off' | 'idle' | 'syncing' | 'offline' | 'error';
  lastSyncedAt?: string;
  progress?: SyncProgress;
  error?: string;
  /** why the account was signed out: kept until it is dismissed or someone signs in */
  notice?: string;
  /** what was done as asked (the cloud copy is gone); for this visit only */
  done?: string;
  /** what the server refused to store in the last run, by kind */
  rejected?: Partial<Record<SyncKind, number>>;
  /** a large first download into this browser, shown in ui/FirstSyncDialog.tsx */
  firstSync?: FirstSync;
  /** a sign-in that waits for the user to agree to combine two libraries, shown in ui/MergeDialog.tsx */
  merge?: PendingMerge;
}

export interface FirstSync {
  /** what the cloud copy holds, from /me just before the download starts */
  usage: Usage;
  /** connection speed when it started (browsers keep revising theirs) and the up-front estimate from it */
  mbps: number;
  estimate: number;
  startedAt: number;
  /** where the present attempt began: when, and with how much already here (base64 chars) */
  legAt: number;
  legFrom: number;
  finishedAt?: number;
  /** false once the user hides the dialog; the download carries on */
  open: boolean;
}

export interface PendingMerge {
  account: Account;
  reason: 'other' | 'both';
  local: Usage['kinds'];
  /** undefined when the server could not say */
  remote?: Usage['kinds'];
}

/** A first download smaller than this finishes in a blink: no dialog, just the top-bar indicator. */
export const FIRST_SYNC_MIN_ITEMS = 300;

export const AFTER_CHANGE_MS = 15_000;
/** An edit saved this soon after the page was hidden was saved because of that (review/useNotes.ts). */
const HIDING_MS = 2000;
export const PERIOD_MS = 5 * 60_000;
/** Coming back to the tab syncs when the last run is older than this. */
export const RETURN_MS = 30_000;
/** How long Sign out waits for the last changes to be uploaded before it asks, and for the server to end the sign-in. */
export const SIGN_OUT_MS = 8000;
/** After a failure that may pass (no connection, a server hiccup); then every PERIOD_MS, as always. */
export const RETRY_MS = [15_000, 30_000, 60_000];

/** Which sync kind each watched table feeds. */
const KIND_OF: Record<string, SyncKind> = {
  games: 'game',
  reviews: 'review',
  annotations: 'annotation',
  gameMarks: 'gameMark',
  settings: 'setting',
  puzzleAttempts: 'puzzleAttempt',
  puzzleRuns: 'puzzleRun',
  puzzleCards: 'puzzleCard',
  puzzleSets: 'puzzleSet',
  openingDrills: 'openingDrill',
  repertoire: 'repertoire',
  analyses: 'analysis',
};
const WATCHED = new RegExp(`/(${Object.keys(KIND_OF).join('|')})/`);

type Timer = ReturnType<typeof setTimeout>;

export interface SchedulerDeps {
  db: ChessDB;
  api: AccountApi;
  syncApi: (token: string, signal: AbortSignal) => SyncApi;
  /** what is synced besides the database, and what is left out: the part that lives outside of it */
  extras?: {
    scope(): SyncScope;
    /** something in it changed: a preference (its kind), or what is left out (no kind) */
    subscribe(fn: (kind?: SyncKind) => void): void;
  };
  account: {
    get(): Account | null;
    set(a: Account | null): void;
    subscribe(fn: () => void): () => void;
    notice(): string | undefined;
    setNotice(text: string | undefined): void;
  };
  clock: {
    now(): number;
    setTimeout(fn: () => void, ms: number): Timer;
    clearTimeout(t: Timer): void;
    setInterval(fn: () => void, ms: number): unknown;
  };
  page: {
    visible(): boolean;
    onVisibility(fn: () => void): void;
    onOnline(fn: () => void): void;
  };
  /** runs fn while no other tab syncs this browser's data; the signal ends the wait for that */
  exclusive: (fn: () => Promise<void>, signal: AbortSignal) => Promise<void>;
}

const mayPass = (e: unknown) => e instanceof ApiError && (e.offline || e.status === 429 || e.status >= 500);

const OFF = {
  state: 'off',
  lastSyncedAt: undefined,
  progress: undefined,
  error: undefined,
  rejected: undefined,
  firstSync: undefined,
} as const;

export function createScheduler({ db, api, syncApi, extras, account, clock, page, exclusive }: SchedulerDeps) {
  /**
   * Kinds written locally since the last successful run. Only these are diffed for the push (diffing 50k game keys
   * every few minutes for nothing is wasted work). Everything is dirty at start, as nothing is known yet.
   */
  const dirty = new Set<SyncKind>();
  const allDirty = () => [...Object.values(KIND_OF), 'pref' as const].forEach((k) => dirty.add(k));
  allDirty();
  const scope = () => extras?.scope() ?? {};
  /** what the server refused (engine.ts), kept until it changes or the page is loaded again */
  const rejected = new Map<string, string>();

  let status: SyncStatus = { state: account.get() ? 'idle' : 'off', notice: account.notice() };
  const subs = new Set<() => void>();
  let running: Promise<void> | null = null;
  let stop = new AbortController();
  let again = false;
  /** a watched table was written since the last run began: by the user, or by the run itself storing what it pulled */
  let written = false;
  /** failures in a row that may pass by themselves */
  let failures = 0;
  let timer: { id: Timer; at: number } | null = null;
  let started = false;
  let hiddenAt = -Infinity;
  /** when a run last succeeded in this tab */
  let lastRun = -Infinity;

  function set(patch: Partial<SyncStatus>) {
    status = { ...status, ...patch };
    for (const s of [...subs]) s();
  }

  /** Syncs now (or joins the run in progress, then runs once more). */
  function syncNow(): Promise<void> {
    if (!account.get()) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    unschedule();
    stop = new AbortController();
    const { signal } = stop;
    running = (async () => {
      let retryIn: number | undefined;
      set({ state: 'syncing', progress: soFar(), error: undefined });
      try {
        await exclusive(async () => {
          retryIn = await runs(signal);
        }, signal);
      } catch (e) {
        if (!signal.aborted) throw e;
        set({ state: 'idle', progress: soFar() }); // cancelled while another tab was syncing
      } finally {
        running = null;
        if (!account.get()) set(OFF);
        else if (retryIn !== undefined) scheduleSync(retryIn);
        // Written during the run, so maybe too late for it. What the run itself stored looks the same, and costs one
        // more run that finds nothing to do.
        else if (written || signal.aborted) scheduleSync(AFTER_CHANGE_MS);
      }
    })();
    return running;
  }

  /** Ends the run in progress. What it did so far is kept, and the next run goes on from there. */
  async function cancel() {
    stop.abort();
    await running;
  }

  /** A first download that stopped keeps its progress on the screen until it goes on. */
  const stoppedAt = () => (status.firstSync && !status.firstSync.finishedAt ? status.progress : undefined);
  /** The same for a run that starts: it pulls first, so 'push' would be wrong (`downloadsDone`). */
  const soFar = () => (status.progress?.phase === 'pull' ? stoppedAt() : undefined);

  /** Runs until nobody asked for another one. Returns when to try again after a failure, if soon. */
  async function runs(signal: AbortSignal): Promise<number | undefined> {
    let epochRetries = 0;
    let retryIn: number | undefined;
    do {
      again = false;
      retryIn = undefined;
      const a = account.get(); // may have gone while another tab was syncing
      if (!a || signal.aborted) break;
      set({ state: 'syncing', progress: soFar(), error: undefined });
      let taken = new Set<SyncKind>();
      try {
        await prepareFirstSync(a.token, a.userId, signal);
        // taken before the run: a write that lands during it stays dirty for the next one
        taken = new Set(dirty);
        dirty.clear();
        written = false;
        const r = await runSync({
          kinds: taken,
          db,
          api: syncApi(a.token, signal),
          scope: scope(),
          signal,
          rejected,
          userId: a.userId,
          onProgress: (progress) => set({ progress }),
        });
        failures = 0;
        lastRun = clock.now();
        set({
          state: 'idle',
          lastSyncedAt: r.at,
          rejected: r.rejected,
          progress: undefined,
          firstSync: status.firstSync && {
            ...status.firstSync,
            finishedAt: status.firstSync.finishedAt ?? clock.now(),
          },
        });
      } catch (e) {
        taken.forEach((k) => dirty.add(k)); // the run did not finish: nothing it covered is known to be pushed
        if (signal.aborted) {
          set({ state: 'idle', progress: soFar() });
          break;
        }
        const err = e instanceof ApiError ? e : null;
        if (err?.status === 401) {
          // signed out in another tab meanwhile: nothing to explain
          const removed = account.get()?.token === a.token;
          if (removed) await forget('Your sign-in expired or was removed. Sign in again to keep syncing.');
          break;
        }
        if (err?.code === 'epoch_changed' && epochRetries++ < 1) {
          again = true;
          continue;
        }
        if (mayPass(e)) retryIn = RETRY_MS[failures++];
        set({
          state: err?.offline ? 'offline' : 'error',
          progress: stoppedAt(),
          error: (e as Error).message || 'Sync failed.',
        });
      }
    } while (again);
    return retryIn;
  }

  /** Resolves when no run is still downloading: a delete made meanwhile would miss the games yet to come. */
  async function downloadsDone() {
    while (status.state === 'syncing' && status.progress?.phase !== 'push')
      await new Promise<void>((r) => clock.setTimeout(r, 200));
  }

  /** Before this browser's first completed sync for the account, sizes the download so a large one can be shown. */
  async function prepareFirstSync(token: string, userId: number, signal: AbortSignal) {
    const s = await loadSyncState(db);
    const legFrom = (s?.userId === userId && s.received?.chars) || 0;
    if (status.firstSync && !status.firstSync.finishedAt) {
      set({ firstSync: { ...status.firstSync, legAt: clock.now(), legFrom } }); // it goes on where it stopped
      return;
    }
    if (s?.userId === userId && s.lastSyncedAt) return;
    const cancelled = new Promise<null>((r) => signal.addEventListener('abort', () => r(null)));
    const me = await Promise.race([api.me(token).catch(() => null), cancelled]);
    if (!me) return;
    const items = Object.values(me.usage.kinds).reduce((a, n) => a + (n ?? 0), 0);
    if (items < FIRST_SYNC_MIN_ITEMS) return;
    const mbps = connectionMbps();
    const left = 1 - Math.min(1, legFrom / Math.max(1, downloadChars(me.usage)));
    set({
      firstSync: {
        usage: me.usage,
        mbps,
        estimate: estimateSeconds(me.usage, mbps) * left,
        startedAt: clock.now(),
        legAt: clock.now(),
        legFrom,
        open: true,
      },
    });
  }

  /** Hides the first-sync dialog (the download continues), or reopens it from the top bar. */
  function showFirstSync(open: boolean) {
    if (!status.firstSync) return;
    // closing a finished download forgets it
    set({ firstSync: !open && status.firstSync.finishedAt ? undefined : { ...status.firstSync, open } });
  }

  function unschedule() {
    if (timer) clock.clearTimeout(timer.id);
    timer = null;
  }

  /** Schedules a sync in `ms`, unless one is already due sooner. */
  function scheduleSync(ms: number) {
    const at = clock.now() + ms;
    if (!account.get() || (timer && timer.at <= at)) return;
    unschedule();
    const id = clock.setTimeout(() => {
      timer = null;
      void syncNow();
    }, ms);
    timer = { id, at };
  }

  async function showLastSync() {
    const a = account.get();
    const s = a && (await loadSyncState(db));
    if (s?.lastSyncedAt && s.userId === a?.userId && !status.lastSyncedAt) set({ lastSyncedAt: s.lastSyncedAt });
  }

  /** Something that syncs was written here. */
  function changed() {
    written = true;
    // not while a retry is waiting: every write of a bulk review would cut its delay short
    const hiding = !page.visible() && clock.now() - hiddenAt < HIDING_MS;
    if (!running && (!timer || hiding)) scheduleSync(hiding ? 0 : AFTER_CHANGE_MS);
  }

  /** Installs the triggers. Called once from main.tsx. */
  function startSync() {
    if (started) return;
    started = true;
    const mine = `idb://${db.name}/`;
    Dexie.on('storagemutated', (parts) => {
      let watched = false;
      for (const k of Object.keys(parts)) {
        const t = k.startsWith(mine) && WATCHED.exec(k)?.[1];
        if (t) {
          dirty.add(KIND_OF[t]);
          watched = true;
        }
      }
      if (watched) changed();
    });
    extras?.subscribe((kind) => {
      if (!account.get()) return;
      if (kind) dirty.add(kind);
      else allDirty();
      changed();
    });
    page.onOnline(() => scheduleSync(1000));
    page.onVisibility(() => {
      if (!page.visible()) {
        // the page may not come back: send what is waiting now
        hiddenAt = clock.now();
        if (written && !running) void syncNow();
        return;
      }
      if (clock.now() - lastRun > RETURN_MS) scheduleSync(1000);
    });
    clock.setInterval(() => {
      if (page.visible()) scheduleSync(0);
    }, PERIOD_MS);
    account.subscribe(() => {
      if (account.get()) {
        failures = 0;
        allDirty(); // whatever changed while signed out
        set({ state: status.state === 'off' ? 'idle' : status.state, notice: undefined, done: undefined });
        void showLastSync();
        scheduleSync(0);
      } else {
        unschedule();
        set({ ...OFF, notice: account.notice() }); // also when another tab signed out
      }
    });
    void showLastSync();
    scheduleSync(1500);
  }

  /**
   * Signs out locally. Local data stays, and so does the record of what was synced: signing in to the same account
   * again carries on from there, deletions included.
   */
  async function forget(notice?: string, done?: string) {
    unschedule();
    if (done) await resetSyncState(db); // the cloud copy is gone
    rejected.clear();
    account.setNotice(notice); // first: other tabs read it when they see the account go
    account.set(null);
    set({ ...OFF, notice, done });
  }

  function dismissNotice() {
    account.setNotice(undefined);
    set({ notice: undefined, done: undefined });
  }

  // ---- account actions used by the Settings page

  /**
   * Trades the emailed code for a sign-in. When that would combine two libraries, it stops at `status.merge` until
   * `answerMerge`; nothing is uploaded or downloaded before that.
   */
  async function signIn(email: string, code: string) {
    const r = await api.verify(email, code);
    const a: Account = { token: r.token, email: r.user.email, userId: r.user.id };
    const [state, local, me] = await Promise.all([
      loadSyncState(db),
      localItems(db),
      api.me(a.token).catch(() => undefined),
    ]);
    const remote = me?.usage.kinds;
    const reason = mergeQuestion(a.userId, state?.userId, local, remote);
    if (reason) set({ merge: { account: a, reason, local, remote } });
    else enter(a);
  }

  function enter(a: Account) {
    account.setNotice(undefined);
    account.set(a); // the listener starts a sync
  }

  async function answerMerge(combine: boolean) {
    const a = status.merge?.account;
    if (!a) return;
    set({ merge: undefined });
    if (combine) enter(a);
    else await api.logout(a.token).catch(() => undefined);
  }

  /**
   * Uploads what is waiting, then signs out; a download that is running is dropped. When the upload fails or takes long
   * it returns how many changes the account does not have yet and stays signed in, unless the sign-in had expired;
   * `force` signs out all the same.
   */
  async function signOut(force = false): Promise<number> {
    const a = account.get();
    if (!a) return 0;
    if (!force && (await countUnsynced(db, scope()))) {
      const late = clock.setTimeout(() => void cancel(), SIGN_OUT_MS);
      await syncNow();
      clock.clearTimeout(late);
      const sent = status.state === 'idle' && !stop.signal.aborted && !rejected.size;
      const waiting = sent ? 0 : await countUnsynced(db, scope());
      if (waiting || !account.get()) return waiting;
    }
    await cancel();
    // a server that does not answer must not keep anyone signed in here
    await new Promise<void>((done) => {
      const late = clock.setTimeout(done, SIGN_OUT_MS);
      void api
        .logout(a.token)
        .catch(() => undefined)
        .then(() => {
          clock.clearTimeout(late);
          done();
        });
    });
    await forget();
    return 0;
  }

  /** Deletes the cloud copy, which ends every sign-in of the account (or the others would upload theirs again). */
  async function wipeCloud() {
    const a = account.get();
    if (!a) return;
    unschedule();
    await cancel();
    await api.wipe(a.token);
    await api.logout(a.token).catch(() => undefined); // for a server from before 3.0.0, which keeps the sign-ins
    await forget(
      undefined,
      'The cloud copy was deleted and every browser was signed out. Your games are still in this browser.',
    );
  }

  async function deleteAccount() {
    const a = account.get();
    if (!a) return;
    unschedule();
    await cancel();
    await api.deleteAccount(a.token);
    await forget(undefined, 'Your account and its cloud copy were deleted. Your games are still in this browser.');
  }

  return {
    getSyncStatus: () => status,
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    syncNow,
    scheduleSync,
    startSync,
    showFirstSync,
    downloadsDone,
    dismissNotice,
    signIn,
    answerMerge,
    signOut,
    wipeCloud,
    deleteAccount,
  };
}

const app = createScheduler({
  db: appDb,
  api: httpApi,
  syncApi,
  extras: {
    scope: () => ({ prefs: SYNCED_PREFS, off: kindsOff() }),
    subscribe: (fn) => {
      onPrefChange(() => fn('pref'));
      onChoice(() => fn());
    },
  },
  account: {
    get: getAccount,
    set: setAccount,
    subscribe: subscribeAccount,
    notice: getSignedOutNotice,
    setNotice: setSignedOutNotice,
  },
  clock: {
    now: () => Date.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (t) => clearTimeout(t),
    setInterval: (fn, ms) => setInterval(fn, ms),
  },
  page: {
    visible: () => document.visibilityState === 'visible',
    onVisibility: (fn) => document.addEventListener('visibilitychange', fn),
    onOnline: (fn) => window.addEventListener('online', fn),
  },
  // without Web Locks (an old browser) tabs may sync at the same time, which is only wasteful
  exclusive: (fn, signal) => (navigator.locks ? navigator.locks.request('chess-stats:sync', { signal }, fn) : fn()),
});

export const {
  getSyncStatus,
  syncNow,
  startSync,
  showFirstSync,
  downloadsDone,
  dismissNotice,
  signIn,
  answerMerge,
  signOut,
  wipeCloud,
  deleteAccount,
} = app;

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(app.subscribe, getSyncStatus, getSyncStatus);
}
