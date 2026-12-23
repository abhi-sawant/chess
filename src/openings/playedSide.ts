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

export type OpeningSort = 'games' | 'score' | 'points';

/**
 * The openings table's order. By score or points, the ones with too few games to say anything (`min`) come last, and
 * after the others of their kind those without points.
 */
export function sortOpenings<T extends { games: number; scorePct: number; points?: number }>(
  rows: readonly T[],
  by: OpeningSort,
  up: boolean,
  min: number,
): T[] {
  const dir = up ? 1 : -1;
  if (by === 'games') return [...rows].sort((a, b) => dir * (a.games - b.games));
  const value = (o: T) => (by === 'score' ? o.scorePct : o.points);
  const last = (o: T) => (value(o) === undefined ? 2 : Number(o.games < min));
  return [...rows].sort((a, b) => last(a) - last(b) || dir * ((value(a) ?? 0) - (value(b) ?? 0)) || b.games - a.games);
}

/** The side they mostly had; undefined when it was even. */
export const mostlyAs = (p: Pick<Played, 'white' | 'black'> | undefined): 'white' | 'black' | undefined =>
  !p || p.white === p.black ? undefined : p.white > p.black ? 'white' : 'black';
