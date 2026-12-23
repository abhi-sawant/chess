import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ChessDB, type UsernameEntry } from '../db/schema';

export const sameUsername = (a: UsernameEntry, b: UsernameEntry) =>
  a.platform === b.platform && a.name.toLowerCase() === b.name.toLowerCase();

/** The name as typed or pasted, without the "@" that profiles show before it. */
export const cleanUsername = (typed: string) => typed.trim().replace(/^@\s*/, '');

/** How many games each of these usernames matches, read from an index. */
export async function gamesPerUsername(database: ChessDB, usernames: UsernameEntry[]): Promise<number[]> {
  const index = database.gameFacts.where('[platform+account]');
  return Promise.all(
    usernames.map(async ({ platform, name }) => {
      // the accounts are as the site writes them; there are only as many as you have
      const accounts = (await database.gameFacts
        .where('[platform+account]')
        .between([platform, Dexie.minKey], [platform, Dexie.maxKey])
        .uniqueKeys()) as unknown as [string, string][];
      const mine = accounts.filter(([, a]) => a.toLowerCase() === name.toLowerCase());
      return mine.length ? index.anyOf(mine).count() : 0;
    }),
  );
}

export const useGamesPerUsername = (usernames: UsernameEntry[] | undefined) =>
  useLiveQuery(async () => usernames && { usernames, counts: await gamesPerUsername(db, usernames) }, [usernames]);
