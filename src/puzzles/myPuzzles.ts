import Dexie from 'dexie';
import { useSyncExternalStore } from 'react';
import { requestMine } from './client';
import { loadPrefs } from '../engine/prefs';
import type { ReviewMethod } from '../review/types';
import type { Puzzle } from './types';

/**
 * Puzzles from the user's reviewed games, built in the worker. One shared store for every component that shows them
 * (not a live query each): reloads are coalesced to one per REFRESH_MS and only happen while something is using them.
 */
const REFRESH_MS = 3000;

export interface MyPuzzles {
  /** undefined until the first load finishes */
  puzzles?: Puzzle[];
  /** the last load failed */
  failed: boolean;
  error?: unknown;
}

const IDLE: MyPuzzles = { failed: false };
let state: MyPuzzles = IDLE;
const subs = new Set<() => void>();
let loading = false;
let stale = true;
let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;
/** the default method (Settings) the puzzles were judged with: changing it there rebuilds them */
let judgedWith: ReviewMethod | undefined;

function set(next: MyPuzzles) {
  state = next;
  for (const s of [...subs]) s();
}

async function load() {
  if (loading) return;
  loading = true;
  stale = false;
  judgedWith = loadPrefs().method;
  try {
    set({ puzzles: await requestMine(judgedWith), failed: false });
  } catch (error) {
    stale = true; // try again the next time a page needs them
    set({ ...state, failed: true, error });
  } finally {
    loading = false;
  }
}

function schedule() {
  stale = true;
  if (timer || !subs.size) return;
  timer = setTimeout(() => {
    timer = undefined;
    if (loading) schedule();
    else if (subs.size) void load();
  }, REFRESH_MS);
}

function subscribe(fn: () => void) {
  if (!started) {
    started = true;
    Dexie.on('storagemutated', (parts) => {
      if (Object.keys(parts).some((k) => /\/(gameFacts|reviews)\//.test(k))) schedule();
    });
  }
  subs.add(fn);
  if (stale || judgedWith !== loadPrefs().method) void load();
  return () => {
    subs.delete(fn);
  };
}

const noSubscribe = () => () => undefined;

/** `on: false` loads nothing, for components that only need these puzzles in one mode. */
export function useMyPuzzles(on = true): MyPuzzles {
  return useSyncExternalStore(on ? subscribe : noSubscribe, () => (on ? state : IDLE));
}

export function retryMyPuzzles() {
  set({ ...state, failed: false });
  void load();
}
