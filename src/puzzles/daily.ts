import { rng32, type PuzzleMeta } from './codec';
import type { ShardLoader } from './picker';
import type { Puzzle } from './types';

export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** Same puzzle all day: a popular, well-played puzzle between 1500 and 1900, chosen from the date. */
export async function dailyPuzzle(meta: PuzzleMeta, load: ShardLoader, day = todayKey()): Promise<Puzzle | undefined> {
  const rand = rng32(hash(day));
  const pool = meta.shards.filter((s) => s.band >= 1500 && s.band < 1900);
  if (!pool.length) return undefined;
  const shard = pool[Math.floor(rand() * pool.length)];
  const ps = (await load(shard.file, meta)).filter((p) => p.popularity >= 90 && p.plays >= 500 && p.moves.length >= 4);
  const list = ps.length ? ps : await load(shard.file, meta);
  return list[Math.floor(rand() * list.length)];
}
