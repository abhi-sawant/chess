// Installable-app plumbing: service worker updates, the browser's install prompt and persistent storage.
// A singleton outside React (like sync/scheduler.ts), started once from main.tsx; components read it via usePwa().
import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';

/** Chromium's install prompt event (not in lib.dom). */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PwaState {
  /** a new version is downloaded and waiting; applyUpdate() activates it and reloads */
  needRefresh: boolean;
  /** another tab switched to the new version: this one still runs the old one and reloads when the user says so */
  updated: boolean;
  /** Later was pressed: the prompt stays away until the next version, Settings still offers the update */
  later: boolean;
  /** the app shell was just cached for the first time */
  offlineReady: boolean;
  /** the browser offered an install prompt we can show (Chromium) */
  canInstall: boolean;
  /** running as an installed app (its own window) */
  installed: boolean;
  /** iOS/iPadOS Safari: no prompt API, the user installs via Share > Add to Home Screen */
  iosManual: boolean;
  /** navigator.storage.persisted(): data is safe from eviction under storage pressure. null = unknown/unsupported */
  persisted: boolean | null;
}

/** What each version changed. */
export const CHANGELOG_URL = 'https://github.com/abhi-sawant/chess/blob/master/CHANGELOG.md';

const UPDATE_CHECK_MS = 60 * 60 * 1000;

const standalone = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let state: PwaState = {
  needRefresh: false,
  updated: false,
  later: false,
  offlineReady: false,
  canInstall: false,
  installed: false,
  iosManual: false,
  persisted: null,
};
const subs = new Set<() => void>();
const set = (patch: Partial<PwaState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

let deferred: BeforeInstallPromptEvent | null = null;
let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
let started = false;
/** Reload was pressed in this tab */
let asked = false;

export function startPwa() {
  if (started) return;
  started = true;
  const installed = standalone();
  set({ installed, iosManual: !installed && isIos() });

  updateSW = registerSW({
    onNeedRefresh: () => set({ needRefresh: true, later: false }),
    // Every open tab gets the new service worker. Only the one that asked reloads: another may be busy importing or
    // in a timed puzzle run.
    onNeedReload: () => {
      if (asked) location.reload();
      else set({ needRefresh: false, updated: true, later: false });
    },
    onOfflineReady: () => set({ offlineReady: true }),
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // Long-lived tabs and installed windows would otherwise only see a new build on the next cold start.
      setInterval(() => {
        if (document.visibilityState === 'visible' && navigator.onLine) void reg.update();
      }, UPDATE_CHECK_MS);
    },
  });

  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // show our own Install button instead of the mini-infobar
    deferred = e as BeforeInstallPromptEvent;
    set({ canInstall: true });
  });
  addEventListener('appinstalled', () => {
    deferred = null;
    set({ canInstall: false });
    void requestPersistentStorage();
  });
  matchMedia('(display-mode: standalone)').addEventListener('change', () => set({ installed: standalone() }));

  void navigator.storage?.persisted?.().then(
    (p) => set({ persisted: p }),
    () => undefined,
  );
  // An installed app is a deliberate choice to keep the data here; Chromium grants this without a prompt.
  if (installed) void requestPersistentStorage();
}

/** Shows the browser's install dialog. Resolves true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  set({ canInstall: false });
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}

/** Asks the browser not to evict this site's data (IndexedDB, caches) under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  const ok = await navigator.storage.persist().catch(() => false);
  set({ persisted: ok });
  return ok;
}

/** Firefox shows the user a prompt for persistent storage, so there it must follow a click on a button that says so. */
export const asksForStorage = () => /firefox\//i.test(navigator.userAgent);

/** After an import: ask for persistent storage where that happens silently. */
export async function protectImportedData(): Promise<void> {
  if (state.persisted === false && !asksForStorage()) await requestPersistentStorage();
}

/** Activates the waiting service worker and reloads this tab into the new version. */
export async function applyUpdate() {
  if (state.updated) {
    location.reload();
    return;
  }
  asked = true;
  // On the very first visit no service worker controls the page yet, and then onNeedReload never comes.
  if (!navigator.serviceWorker.controller) {
    const next = (await navigator.serviceWorker.getRegistration())?.waiting;
    next?.addEventListener('statechange', () => next.state === 'activated' && location.reload());
  }
  void updateSW?.(true);
}

export function dismissUpdate() {
  set({ later: true });
}
export function dismissOfflineReady() {
  set({ offlineReady: false });
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export function usePwa(): PwaState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}
