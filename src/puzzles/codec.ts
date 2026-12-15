// Compact shard format shared by scripts/build-puzzles.ts and the app.
// One TSV row per puzzle:
//   id  fen  moves(space-separated UCI)  rating  rd  popularity  plays  themes  game  openings
// themes/openings are comma-separated base-36 indexes into meta.themes / meta.openings;
// game is the lichess URL without "https://lichess.org/".
import type { Puzzle } from './types';

export const META_VERSION = 1;
export const BAND = 50;
export const LICHESS = 'https://lichess.org/';

export interface ShardInfo {
  file: string;
  /** lower bound of the rating band */
  band: number;
  count: number;
  /** puzzles per theme index (sparse: index -> count) */
  themes: Record<string, number>;
  /** puzzles per opening family index (sparse) */
  openings: Record<string, number>;
}

export interface PuzzleMeta {
  version: number;
  builtAt: string;
  source: string;
  total: number;
  themes: string[];
  openings: string[];
  /** indexes into `openings` that are families (first tag of a puzzle) */
  families: number[];
  shards: ShardInfo[];
}

/** A raw CSV row of the lichess dump, already split. */
export interface CsvPuzzle {
  id: string;
  fen: string;
  moves: string;
  rating: number;
  rd: number;
  popularity: number;
  plays: number;
  themes: string[];
  gameUrl: string;
  openings: string[];
}

/** PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags */
export function parseCsvLine(line: string): CsvPuzzle | null {
  const f = line.split(',');
  if (f.length < 9 || f[0] === 'PuzzleId') return null;
  const rating = Number(f[3]);
  if (!f[0] || !f[1] || !f[2] || !Number.isFinite(rating)) return null;
  return {
    id: f[0],
    fen: f[1],
    moves: f[2],
    rating,
    rd: Number(f[4]) || 0,
    popularity: Number(f[5]) || 0,
    plays: Number(f[6]) || 0,
    themes: f[7] ? f[7].trim().split(' ').filter(Boolean) : [],
    gameUrl: f[8] ?? '',
    openings: f[9] ? f[9].trim().split(' ').filter(Boolean) : [],
  };
}

const b36 = (n: number) => n.toString(36);
const unb36 = (s: string) => parseInt(s, 36);

export function encodeRow(p: CsvPuzzle, themeIdx: (t: string) => number, openingIdx: (o: string) => number): string {
  return [
    p.id,
    p.fen,
    p.moves,
    p.rating,
    p.rd,
    p.popularity,
    p.plays,
    p.themes.map((t) => b36(themeIdx(t))).join(','),
    p.gameUrl.startsWith(LICHESS) ? p.gameUrl.slice(LICHESS.length) : p.gameUrl,
    p.openings.map((o) => b36(openingIdx(o))).join(','),
  ].join('\t');
}

export function decodeRow(line: string, meta: Pick<PuzzleMeta, 'themes' | 'openings'>): Puzzle {
  const f = line.split('\t');
  const idx = (s: string, list: string[]) =>
    s
      ? s
          .split(',')
          .map((x) => list[unb36(x)])
          .filter(Boolean)
      : [];
  const game = f[8] ?? '';
  return {
    id: f[0],
    fen: f[1],
    moves: f[2].split(' '),
    rating: Number(f[3]),
    rd: Number(f[4]),
    popularity: Number(f[5]),
    plays: Number(f[6]),
    themes: idx(f[7] ?? '', meta.themes),
    gameUrl: game ? (game.startsWith('http') ? game : LICHESS + game) : undefined,
    openings: idx(f[9] ?? '', meta.openings),
    source: 'lichess',
  };
}

export function decodeShard(text: string, meta: Pick<PuzzleMeta, 'themes' | 'openings'>): Puzzle[] {
  const out: Puzzle[] = [];
  for (const line of text.split('\n')) if (line) out.push(decodeRow(line, meta));
  return out;
}

export const bandOf = (rating: number) => Math.floor(rating / BAND) * BAND;

/** Small seeded PRNG (mulberry32). */
export function rng32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
