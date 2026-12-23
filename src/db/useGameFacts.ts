import { useEffect, useSyncExternalStore } from 'react';
import { factsStore } from './factsStore';
import { ensureFacts, FACTS_VERSION, type GameFact } from './gameFacts';
import { db, type ChessDB } from './schema';

/** Rows per read: one read of a whole large library holds up every write to the facts for a second or more. */
const PAGE = 2500;

async function allFacts(from: ChessDB): Promise<GameFact[]> {
  const all: GameFact[] = [];
  for (;;) {
    const page = await (
      all.length ? from.gameFacts.where('id').above(all[all.length - 1].id) : from.gameFacts.orderBy('id')
    )
      .limit(PAGE)
      .toArray();
    for (const f of page) all.push(f);
    if (page.length < PAGE) break;
  }
  return all.sort((a, b) => (a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : 0));
}

/**
 * Every fact, oldest first. While `refreshFacts` is still rewriting the facts of an older version (minutes for a large
 * library), only some of them know their account, and one account would show as two. Until it is done none of them does.
 */
export async function readFacts(from: ChessDB): Promise<{ facts: GameFact[]; settled: boolean }> {
  const row = await from.settings.get('factsVersion');
  const done = row?.key === 'factsVersion' && row.value >= FACTS_VERSION;
  const all = await allFacts(from);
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
