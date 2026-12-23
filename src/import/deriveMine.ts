import type { Game, MyResult, UsernameEntry } from '../db/schema';

// Apart from normalizeGame.ts, which brings in the whole opening table: the account sync needs only this.

/** Fills the "my" fields from the usernames in Settings. Pure; safe to rerun. */
export function deriveMine<T extends Game>(g: T, usernames: UsernameEntry[]): T {
  const mine = new Set(usernames.filter((u) => u.platform === g.platform).map((u) => u.name.toLowerCase()));
  const w = mine.has(g.white.toLowerCase());
  const b = mine.has(g.black.toLowerCase());
  const color = w && !b ? 'white' : b && !w ? 'black' : undefined;
  if (!color) {
    return {
      ...g,
      myColor: undefined,
      myResult: undefined,
      myRating: undefined,
      oppRating: undefined,
      opponent: undefined,
    };
  }
  const myResult: MyResult =
    g.result === '1/2-1/2' ? 'draw' : (g.result === '1-0') === (color === 'white') ? 'win' : 'loss';
  return {
    ...g,
    myColor: color,
    myResult,
    myRating: color === 'white' ? g.whiteElo : g.blackElo,
    oppRating: color === 'white' ? g.blackElo : g.whiteElo,
    opponent: color === 'white' ? g.black : g.white,
  };
}
