import { lastGamesList, NO_FILTER, readGamesUrl } from './gamesFilter';
import { allGameIds } from './gamesQuery';

/** The Games list a review was opened from, as it was then: a game reviewed since still has its place in it. */
let trail: { visit: number; ids: string[] } | undefined;

export const reviewHref = (id: string) => `/game/${id}/review`;

export interface GameStep {
  /** place in the list, from 1 */
  at: number;
  of: number;
  prev?: string;
  next?: string;
}

/** A game's neighbours in the Games list the user came from; null when no list was opened, or it isn't in it. */
export async function stepsAround(id: string): Promise<GameStep | null> {
  const list = lastGamesList();
  if (!list) return null;
  if (trail?.visit !== list.visit) {
    const ids = await allGameIds(readGamesUrl(new URLSearchParams(list.search)).filter);
    trail = { visit: list.visit, ids };
  }
  const { ids } = trail;
  const i = ids.indexOf(id);
  return i < 0 || ids.length < 2 ? null : { at: i + 1, of: ids.length, prev: ids[i - 1], next: ids[i + 1] };
}

/** The newest game waiting in To review, other than this one. */
export async function nextToReview(id: string): Promise<string | undefined> {
  return (await allGameIds({ ...NO_FILTER, review: 'todo' })).find((x) => x !== id);
}
