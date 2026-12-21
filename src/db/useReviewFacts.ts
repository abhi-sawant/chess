import Dexie from 'dexie';
import { useSyncExternalStore } from 'react';
import type { ReviewFact } from '../review/reviewFacts';
import { db } from './schema';

/**
 * Every review fact, keyed by game id: a shared store like `useGameFacts`, reloaded at most every REFRESH_MS while a
 * page is using it (the background filler writes them 20 at a time). undefined only on the very first load.
 */
const REFRESH_MS = 2000;

let facts: Map<string, ReviewFact> | undefined;
const subs = new Set<() => void>();
let loading = false;
let again = false;
let stale = true;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

async function load() {
  if (loading) {
    again = true;
    return;
  }
  loading = true;
  try {
    do {
      again = false;
      stale = false;
      const rows = await db.reviewFacts.toArray();
      facts = new Map(rows.map((r) => [r.gameId, r]));
      for (const s of [...subs]) s();
    } while (again);
  } finally {
    loading = false;
  }
}

function schedule() {
  stale = true;
  if (timer || !subs.size) return;
  timer = setTimeout(() => {
    timer = null;
    void load();
  }, REFRESH_MS);
}

function subscribe(fn: () => void) {
  if (!started) {
    started = true;
    Dexie.on('storagemutated', (parts) => {
      if (Object.keys(parts).some((k) => /\/reviewFacts\//.test(k))) schedule();
    });
  }
  subs.add(fn);
  if (stale && !loading) void load();
  return () => {
    subs.delete(fn);
  };
}

export function useReviewFacts(): Map<string, ReviewFact> | undefined {
  return useSyncExternalStore(subscribe, () => facts);
}
