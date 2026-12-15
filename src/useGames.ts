import { useLiveQuery } from 'dexie-react-hooks';
import { getUsernames, type UsernameEntry } from './db/schema';

export function useUsernames(): UsernameEntry[] | undefined {
  return useLiveQuery(getUsernames, []);
}
