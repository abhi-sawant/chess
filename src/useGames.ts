import { useLiveQuery } from 'dexie-react-hooks';
import { db, getUsernames, type Game, type UsernameEntry } from './db/schema';

/** undefined while loading. */
export function useGames(): Game[] | undefined {
  return useLiveQuery(() => db.games.toArray(), []);
}

export function useUsernames(): UsernameEntry[] | undefined {
  return useLiveQuery(getUsernames, []);
}
