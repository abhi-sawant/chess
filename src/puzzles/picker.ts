import { BAND, type PuzzleMeta, type ShardInfo } from './codec';
import type { Angle, Puzzle } from './types';

/** The tags of an `opening:<tag>` angle; an opening the database knows by several names has them joined by commas. */
const openingTags = (angle: Angle) => angle.slice(8).split(',');

/** Does a puzzle belong to an angle (mix, a theme key or `opening:<family>`)? */
export function matches(p: Puzzle, angle: Angle): boolean {
  if (angle === 'mix') return true;
  if (angle.startsWith('opening:')) return openingTags(angle).some((t) => p.openings.includes(t));
  return p.themes.includes(angle);
}

/** How many puzzles of this angle a shard holds, from the meta counts. */
export function shardCount(meta: Pick<PuzzleMeta, 'themes' | 'openings'>, s: ShardInfo, angle: Angle): number {
  if (angle === 'mix') return s.count;
  if (angle.startsWith('opening:')) {
    return openingTags(angle).reduce((n, t) => {
      const i = meta.openings.indexOf(t);
      return n + (i < 0 ? 0 : (s.openings[i] ?? 0));
    }, 0);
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
    pool = withCount.filter((x) => Math.abs(middle(x.s) - target) <= win);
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
  /**
   * Rated training: leaves out puzzles that players dislike or whose rating is still uncertain, unless there is nothing
   * else near the target.
   */
  settled?: boolean;
  /** only puzzles solved by this side */
  color?: 'w' | 'b';
  /**
   * Storm, Streak and Rush: use any file on the device within the window, never a new one while those have puzzles, so
   * a run rarely waits for a download. Training stays closer to the target and takes a new file now and then.
   */
  sparing?: boolean;
}

/** The solver's colour: the side NOT to move in the starting FEN (the opponent plays moves[0]). */
export const solverColor = (p: Puzzle): 'w' | 'b' => (p.fen.split(' ')[1] === 'w' ? 'b' : 'w');

/** Can a rating be built on it? About nine in ten puzzles; fewer at the very top and bottom. */
const isSettled = (p: Puzzle) => p.rd <= 110 && p.popularity >= 50;

/** Pick from loaded puzzles: unseen, matching, near the target, favouring popular ones. */
export function chooseFrom(puzzles: Puzzle[], o: ChooseOpts): Puzzle | undefined {
  const ok = puzzles.filter(
    (p) =>
      !o.exclude.has(p.id) &&
      matches(p, o.angle) &&
      (!o.maxMoves || p.moves.length <= o.maxMoves) &&
      (!o.color || solverColor(p) === o.color) &&
      (!o.settled || isSettled(p)),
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

/** A puzzle this far from the target of a set is as good as one right at it. */
const SET_STEP = 50;

/** `count` different puzzles for a set, the nearest to the target first in line; fewer when there are no more. */
export async function pickMany(
  meta: PuzzleMeta,
  load: ShardLoader,
  o: Pick<ChooseOpts, 'angle' | 'target' | 'exclude' | 'rand'> & { count: number },
  here: OnDevice = NOTHING,
): Promise<Puzzle[]> {
  const far = (s: ShardInfo) => Math.abs(middle(s) - o.target);
  const order = preferOnDevice(shardOrder(meta, o.angle, o.target, o.rand, o.count * 4), here, {
    ...o,
    sparing: true,
  }).sort((a, b) => far(a) - far(b));
  const found = new Map<string, { p: Puzzle; far: number; k: number }>();
  let near = 0;
  for (const s of order.slice(0, 8)) {
    for (const p of await load(s.file, meta)) {
      if (o.exclude.has(p.id) || !matches(p, o.angle) || !isSettled(p)) continue;
      const far = Math.floor(Math.abs(p.rating - o.target) / SET_STEP);
      if (far === 0) near++;
      found.set(p.id, { p, far, k: o.rand() });
    }
    if (near >= o.count) break;
  }
  const best = [...found.values()].sort((a, b) => a.far - b.far || a.k - b.k).slice(0, o.count);
  return best.sort((a, b) => a.k - b.k).map((x) => x.p);
}

export type ShardLoader = (file: string, meta: PuzzleMeta) => Promise<Puzzle[]>;

/** Files already here: unpacked in memory, or saved on this device. */
export interface OnDevice {
  loaded: ReadonlySet<string>;
  saved: ReadonlySet<string>;
}

const NOTHING: OnDevice = { loaded: new Set(), saved: new Set() };

/** Training takes a new file this often although the ones here still have puzzles, for variety. */
const FRESH = 0.05;
/** ... and otherwise uses the files here whose middle is this close to the target; runs accept the whole window. */
const NEAR = 75;
const NEAR_RUN = 100;

const middle = (s: ShardInfo) => s.band + BAND / 2;

/**
 * Puts the files already on the device before the ones to download (a file is about 1.2 MB and holds up to 20,000
 * puzzles), unpacked ones first. Files here but further from the target keep their place among the rest, so a player
 * whose rating moves gets a new file instead of puzzles that are always too easy or too hard. For a rare theme, whose
 * window had to widen, every file in the window counts as near.
 */
export function preferOnDevice(order: ShardInfo[], here: OnDevice, o: Pick<ChooseOpts, 'target' | 'rand' | 'sparing'>) {
  if (!o.sparing && o.rand() < FRESH) return order;
  const dist = (s: ShardInfo) => Math.abs(middle(s) - o.target);
  const wide = order.some((s) => dist(s) > 100);
  const near = (s: ShardInfo) => wide || dist(s) <= (o.sparing ? NEAR_RUN : NEAR);
  // unpacked files count even when they couldn't be saved (no room, or a browser that keeps none)
  const rank = (s: ShardInfo) => (!near(s) ? 2 : here.loaded.has(s.file) ? 0 : here.saved.has(s.file) ? 1 : 2);
  return [...order].sort((a, b) => rank(a) - rank(b));
}

/** The files a run will need for puzzles around `targets` that aren't on the device: the nearest one for each. */
export function missingFor(meta: PuzzleMeta, targets: number[], saved: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const t of targets) {
    const dist = (s: ShardInfo) => Math.abs(middle(s) - t);
    const near = meta.shards.filter((s) => dist(s) <= NEAR_RUN).sort((a, b) => dist(a) - dist(b));
    if (near.length && !near.some((s) => saved.has(s.file) || out.has(s.file))) out.add(near[0].file);
  }
  return [...out];
}

/**
 * A selection this small is gone through to its last puzzle. Its files come nearest first, so another one is only
 * loaded when those before it have nothing left to play.
 */
const SMALL = 500;

/** Pick the next puzzle, loading shards as needed. */
export async function pickPuzzle(
  meta: PuzzleMeta,
  load: ShardLoader,
  o: ChooseOpts,
  here = NOTHING,
): Promise<Puzzle | undefined> {
  if (angleTotal(meta, o.angle) <= SMALL) {
    const dist = (s: ShardInfo) => Math.abs(middle(s) - o.target);
    const files = meta.shards.filter((s) => shardCount(meta, s, o.angle) > 0).sort((a, b) => dist(a) - dist(b));
    for (const s of files) {
      const puzzles = await load(s.file, meta);
      const p = chooseFrom(puzzles, o) ?? (o.settled ? chooseFrom(puzzles, { ...o, settled: false }) : undefined);
      if (p) return p;
    }
    return undefined;
  }
  const order = preferOnDevice(shardOrder(meta, o.angle, o.target, o.rand), here, o);
  let fallback: Puzzle | undefined;
  for (const s of order.slice(0, 6)) {
    const puzzles = await load(s.file, meta);
    const p = chooseFrom(puzzles, o);
    if (p && Math.abs(p.rating - o.target) <= 300) return p;
    fallback ??= p ?? (o.settled ? chooseFrom(puzzles, { ...o, settled: false }) : undefined);
  }
  return fallback;
}
