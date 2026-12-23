import Dexie from 'dexie';
import { useEffect, useSyncExternalStore } from 'react';
import { ensureFacts, FACTS_VERSION, type GameFact } from './gameFacts';
import { db, type ChessDB } from './schema';

/**
 * Facts of every game (oldest first), for the whole-library stats pages. A shared store rather than a live query:
 * an import, a sync or a bulk review writes thousands of times, and a live query would re-read and re-clone all the
 * rows after each write. Here the reload is coalesced to at most one per REFRESH_MS, and only while a page is using
 * the facts. undefined only on the very first load: later mounts start from the last result.
 */
const REFRESH_MS = 1500;

let facts: GameFact[] | undefined;
const subs = new Set<() => void>();
let loading = false;
let again = false;
let stale = true;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let settled = true;

/**
 * Every fact, oldest first. While `refreshFacts` is still rewriting the facts of an older version (minutes for a large
 * library), only some of them know their account, and one account would show as two. Until it is done none of them does.
 */
export async function readFacts(from: ChessDB): Promise<{ facts: GameFact[]; settled: boolean }> {
  const row = await from.settings.get('factsVersion');
  const done = row?.key === 'factsVersion' && row.value >= FACTS_VERSION;
  const all = await from.gameFacts.orderBy('playedAt').toArray();
  if (!done) for (const f of all) f.account = undefined;
  return { facts: all, settled: done };
}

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
      ({ facts, settled } = await readFacts(db));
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

function start() {
  if (started) return;
  started = true;
  Dexie.on('storagemutated', (parts) => {
    // the settings hold the facts' version, which tells when the rewrite is done
    if (Object.keys(parts).some((k) => /\/gameFacts\//.test(k) || (!settled && /\/settings\//.test(k)))) schedule();
  });
}

function subscribe(fn: () => void) {
  start();
  subs.add(fn);
  if (stale && !loading) void load();
  return () => {
    subs.delete(fn);
  };
}

export function useGameFacts(): GameFact[] | undefined {
  useEffect(() => {
    void ensureFacts(db);
  }, []);
  return useSyncExternalStore(subscribe, () => facts);
}
