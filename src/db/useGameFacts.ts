import { useEffect, useSyncExternalStore } from 'react';
import { factsStore } from './factsStore';
import { ensureFacts, FACTS_VERSION, type GameFact } from './gameFacts';
import { db, type ChessDB } from './schema';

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

let settled = true;

/** Facts of every game (oldest first), for the whole-library stats pages. */
const store = factsStore({
  read: async () => {
    const r = await readFacts(db);
    settled = r.settled;
    return r.facts;
  },
  // the settings hold the facts' version, which tells when the rewrite is done
  watches: (k) => /\/gameFacts\//.test(k) || (!settled && /\/settings\//.test(k)),
  every: 1500,
});

export function useGameFacts(): GameFact[] | undefined {
  useEffect(() => {
    // a failure here shows as a failure to read the facts
    void ensureFacts(db).catch(() => undefined);
  }, []);
  return useSyncExternalStore(store.subscribe, store.get);
}
/** The first read failed: show `LoadingStats` with `retryGameFacts`. */
export const useGameFactsFailed = () => useSyncExternalStore(store.subscribe, store.failed);
export const retryGameFacts = store.retry;
