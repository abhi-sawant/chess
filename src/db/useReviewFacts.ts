import { useSyncExternalStore } from 'react';
import type { ReviewFact } from '../review/reviewFacts';
import { factsStore } from './factsStore';
import { db } from './schema';

/** Every review fact, keyed by game id (the background filler writes them 20 at a time). */
const store = factsStore({
  read: async () => new Map((await db.reviewFacts.toArray()).map((r): [string, ReviewFact] => [r.gameId, r])),
  watches: (k) => /\/reviewFacts\//.test(k),
  every: 2000,
});

export function useReviewFacts(): Map<string, ReviewFact> | undefined {
  return useSyncExternalStore(store.subscribe, store.get);
}
/** The first read failed: show `LoadingStats` with `retryReviewFacts`. */
export const useReviewFactsFailed = () => useSyncExternalStore(store.subscribe, store.failed);
export const retryReviewFacts = store.retry;
