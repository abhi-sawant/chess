import type { GameFact } from '../db/gameFacts';
import { courseFamily } from './courses';

export interface Played {
  games: number;
  white: number;
  black: number;
}

/** The user's games by course: how many, and from which side. */
export function playedCourses(
  facts: readonly Pick<GameFact, 'myResult' | 'myColor' | 'opening'>[],
): Map<string, Played> {
  const out = new Map<string, Played>();
  for (const f of facts) {
    if (!f.myResult || !f.opening.family) continue;
    const k = courseFamily(f.opening.family);
    const p = out.get(k) ?? { games: 0, white: 0, black: 0 };
    p.games++;
    if (f.myColor) p[f.myColor]++;
    out.set(k, p);
  }
  return out;
}

export type OpeningSort = 'games' | 'score';

/** The openings table's order. By score, the ones with too few games to say anything (`min`) come last. */
export function sortOpenings<T extends { games: number; scorePct: number }>(
  rows: readonly T[],
  by: OpeningSort,
  up: boolean,
  min: number,
): T[] {
  const dir = up ? 1 : -1;
  if (by === 'games') return [...rows].sort((a, b) => dir * (a.games - b.games));
  return [...rows].sort(
    (a, b) => Number(a.games < min) - Number(b.games < min) || dir * (a.scorePct - b.scorePct) || b.games - a.games,
  );
}

/** The side they mostly had; undefined when it was even. */
export const mostlyAs = (p: Pick<Played, 'white' | 'black'> | undefined): 'white' | 'black' | undefined =>
  !p || p.white === p.black ? undefined : p.white > p.black ? 'white' : 'black';
