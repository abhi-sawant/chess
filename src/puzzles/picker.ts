import { BAND, type PuzzleMeta, type ShardInfo } from './codec';
import type { Angle, Puzzle } from './types';

/** Does a puzzle belong to an angle (mix, a theme key or `opening:<family>`)? */
export function matches(p: Puzzle, angle: Angle): boolean {
  if (angle === 'mix') return true;
  if (angle.startsWith('opening:')) return p.openings.includes(angle.slice(8));
  return p.themes.includes(angle);
}

/** How many puzzles of this angle a shard holds, from the meta counts. */
export function shardCount(meta: Pick<PuzzleMeta, 'themes' | 'openings'>, s: ShardInfo, angle: Angle): number {
  if (angle === 'mix') return s.count;
  if (angle.startsWith('opening:')) {
    const i = meta.openings.indexOf(angle.slice(8));
    return i < 0 ? 0 : (s.openings[i] ?? 0);
  }
  const i = meta.themes.indexOf(angle);
  return i < 0 ? 0 : (s.themes[i] ?? 0);
}

/** Total puzzles per angle (for counts in the UI). */
export function angleTotal(meta: PuzzleMeta, angle: Angle): number {
  return meta.shards.reduce((n, s) => n + shardCount(meta, s, angle), 0);
}

/**
 * Shards to try for a target rating: start with bands within ±100, widen until the window holds at least
 * `need` puzzles of the angle, then order them randomly, weighted by those counts.
 */
export function shardOrder(
  meta: PuzzleMeta,
  angle: Angle,
  target: number,
  rand: () => number,
  need = 200,
): ShardInfo[] {
  const withCount = meta.shards.map((s) => ({ s, n: shardCount(meta, s, angle) })).filter((x) => x.n > 0);
  if (!withCount.length) return [];
  let win = 100;
  let pool = withCount;
  for (; win <= 3000; win += 100) {
    pool = withCount.filter((x) => Math.abs(x.s.band + BAND / 2 - target) <= win);
    if (pool.reduce((a, x) => a + x.n, 0) >= need) break;
  }
  if (!pool.length) pool = withCount;
  // weighted random order (Efraimidis–Spirakis keys)
  return pool
    .map((x) => ({ s: x.s, k: Math.pow(rand(), 1 / x.n) }))
    .sort((a, b) => b.k - a.k)
    .map((x) => x.s);
}

export interface ChooseOpts {
  angle: Angle;
  target: number;
  exclude: Set<string>;
  rand: () => number;
  /** e.g. Storm prefers short puzzles */
  maxMoves?: number;
  /** only puzzles solved by this side */
  color?: 'w' | 'b';
}

/** The solver's colour: the side NOT to move in the starting FEN (the opponent plays moves[0]). */
export const solverColor = (p: Puzzle): 'w' | 'b' => (p.fen.split(' ')[1] === 'w' ? 'b' : 'w');

/** Pick from loaded puzzles: unseen, matching, near the target, favouring popular ones. */
export function chooseFrom(puzzles: Puzzle[], o: ChooseOpts): Puzzle | undefined {
  const ok = puzzles.filter(
    (p) =>
      !o.exclude.has(p.id) &&
      matches(p, o.angle) &&
      (!o.maxMoves || p.moves.length <= o.maxMoves) &&
      (!o.color || solverColor(p) === o.color),
  );
  if (!ok.length) return undefined;
  for (const win of [75, 150, 300, 600]) {
    const near = ok.filter((p) => Math.abs(p.rating - o.target) <= win);
    if (near.length) {
      // weight by popularity (-100..100) so well-liked puzzles come up more often
      let total = 0;
      const w = near.map((p) => (total += Math.max(5, p.popularity + 100)));
      const r = o.rand() * total;
      return near[w.findIndex((x) => x >= r)] ?? near[near.length - 1];
    }
  }
  return ok.reduce((best, p) => (Math.abs(p.rating - o.target) < Math.abs(best.rating - o.target) ? p : best));
}

export type ShardLoader = (file: string, meta: PuzzleMeta) => Promise<Puzzle[]>;

/** Pick the next puzzle, loading shards as needed. */
export async function pickPuzzle(meta: PuzzleMeta, load: ShardLoader, o: ChooseOpts): Promise<Puzzle | undefined> {
  const order = shardOrder(meta, o.angle, o.target, o.rand);
  let fallback: Puzzle | undefined;
  for (const s of order.slice(0, 6)) {
    const p = chooseFrom(await load(s.file, meta), o);
    if (p && Math.abs(p.rating - o.target) <= 300) return p;
    fallback ??= p;
  }
  return fallback;
}
