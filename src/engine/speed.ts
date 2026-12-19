import type { EngineId } from './engines';
import { createReviewEngine, hasPoolModes, reviewPoolSize, type PoolMode } from './reviewEngine';
import { UciEngine } from './uci';

/**
 * How fast this device reviews, learned from its own runs. Browsers don't say which processor they run on, and the
 * same one is faster or slower with its power limits, so the only reliable number is a measured one.
 */

const KEY = 'chess-stats:review-speed';
/** runs shorter than this say little about the next one */
const MIN_POSITIONS = 100;
/** older runs fade once this many positions are remembered, so a change (battery saver, new browser) is picked up */
const MEMORY = 1500;

interface Speed {
  /** wall time per position with the whole pool working */
  ms: number;
  /** positions behind it; 0 for a short speed test */
  n: number;
  /** engines in the pool; absent in speeds saved before Full's pool followed memory (Full ran 2 then) */
  pool?: number;
}
type Speeds = Partial<Record<string, Speed>>;

export interface SpeedEstimate {
  ms: number;
  /** measured: from real runs with these settings. rough: from a speed test, another depth or pool mode. */
  source: 'measured' | 'rough';
}

/** Average nodes per position with the review limits; only used to carry a speed over to another depth. */
const NODES_PER_POS: Record<number, number> = { 12: 80_000, 14: 250_000, 16: 550_000, 18: 1_150_000, 20: 2_300_000 };
const nodesFor = (depth: number) => NODES_PER_POS[depth] ?? NODES_PER_POS[16];

function load(): Speeds {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Speeds | null) ?? {};
  } catch {
    return {};
  }
}

function save(s: Speeds) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage full or blocked: the next estimate is just rougher
  }
}

/** `balanced` has no suffix: speeds saved before there was a choice were measured with that pool. */
const keyOf = (engine: EngineId, depth: number, mode: PoolMode) =>
  `${engine}:${depth}${mode === 'maximum' && hasPoolModes(engine) ? ':maximum' : ''}`;

/**
 * More engines help less and less, as they share cores and the power limit. Measured on a 6-core laptop: 6 to 8 and
 * 8 to 11 engines each gave about 12%.
 */
const gain = (from: number, to: number) => (to / from) ** 0.4;

/** The pool a saved speed was measured with. */
const poolOf = (engine: EngineId, mode: PoolMode, s: Speed) =>
  s.pool ?? (engine === 'full' ? 2 : reviewPoolSize(engine, mode));

/** Add a stretch of a real run. */
export function recordSpeed(engine: EngineId, depth: number, mode: PoolMode, positions: number, busyMs: number) {
  if (positions < MIN_POSITIONS || busyMs <= 0) return;
  const all = load();
  const key = keyOf(engine, depth, mode);
  const pool = reviewPoolSize(engine, mode);
  const saved = all[key];
  // a speed from another pool size says little about this one
  const old = saved && poolOf(engine, mode, saved) === pool ? saved : undefined;
  const n = Math.min(old?.n ?? 0, MEMORY);
  all[key] = { ms: ((old?.ms ?? 0) * n + busyMs) / (n + positions), n: n + positions, pool };
  save(all);
}

export function knownSpeed(engine: EngineId, depth: number, mode: PoolMode): SpeedEstimate | undefined {
  const all = load();
  const exact = all[keyOf(engine, depth, mode)];
  if (exact) {
    const was = poolOf(engine, mode, exact);
    const now = reviewPoolSize(engine, mode);
    if (was === now) return { ms: exact.ms, source: exact.n > 0 ? 'measured' : 'rough' };
    return { ms: exact.ms / gain(was, now), source: 'rough' };
  }
  // the same engine at the nearest depth or in the other mode, real runs before speed tests
  const others = Object.entries(all).flatMap(([k, v]) => {
    const [e, d, m] = k.split(':');
    const from: PoolMode = m ? 'maximum' : 'balanced';
    return e === engine && v ? [{ depth: Number(d), mode: from, ...v }] : [];
  });
  others.sort(
    (a, b) =>
      Number(b.n > 0) - Number(a.n > 0) ||
      Math.abs(a.depth - depth) - Math.abs(b.depth - depth) ||
      Number(b.mode === mode) - Number(a.mode === mode),
  );
  const o = others[0];
  return (
    o && {
      ms: (o.ms * nodesFor(depth)) / nodesFor(o.depth) / gain(poolOf(engine, o.mode, o), reviewPoolSize(engine, mode)),
      source: 'rough' as const,
    }
  );
}

/** Typical middlegame, where engines are slowest. */
const TEST_FEN = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 9';
const TEST_MS = 2000;
/** Short tests run at the CPU's boost clock, which laptops and phones only hold for a minute or two. */
const SUSTAINED = 0.75;

let running: { engine: EngineId; result: Promise<SpeedEstimate | undefined> } | null = null;

/**
 * Run the whole pool for two seconds and remember the result. Undefined when the engine can't start.
 * Callers asking during a test share it, whatever the mode: two at once would each measure half the speed, and the
 * result carries over to the other mode.
 */
export function testSpeed(engine: EngineId, depth: number, mode: PoolMode): Promise<SpeedEstimate | undefined> {
  if (running?.engine === engine) return running.result;
  const result = runTest(engine, depth, mode).finally(() => {
    if (running?.result === result) running = null;
  });
  running = { engine, result };
  return result;
}

async function runTest(engine: EngineId, depth: number, mode: PoolMode): Promise<SpeedEstimate | undefined> {
  const started = await Promise.allSettled(
    Array.from({ length: reviewPoolSize(engine, mode) }, () => createReviewEngine(engine)),
  );
  const engines = started.flatMap((r) => (r.status === 'fulfilled' ? [r.value.engine] : []));
  try {
    if (!engines.length) return undefined;
    const nodes = await Promise.all(engines.map((e: UciEngine) => e.countNodes(TEST_FEN, TEST_MS)));
    const perMs = (nodes.reduce((a, b) => a + b, 0) / TEST_MS) * SUSTAINED;
    if (!(perMs > 0)) return undefined;
    const ms = nodesFor(depth) / perMs;
    const all = load();
    // a real run may have finished meanwhile: never replace it with a test
    const key = keyOf(engine, depth, mode);
    if (!all[key]) save({ ...all, [key]: { ms, n: 0, pool: engines.length } });
    return { ms, source: 'rough' };
  } finally {
    for (const e of engines) e.terminate();
  }
}

/** "under a minute", "about 12 minutes", or a range when the speed is only roughly known. */
export function reviewDuration(sec: number, source: SpeedEstimate['source']): string {
  if (source === 'measured') return `about ${span(sec)}`.replace('about under', 'under');
  const low = span(sec * 0.7);
  const high = span(sec * 1.5);
  if (low === high) return `about ${low}`.replace('about under', 'under');
  if (low === 'under a minute') return `up to ${high}`;
  // "7 to 15 minutes" rather than "7 minutes to 15 minutes"
  const unit = high.slice(high.indexOf(' '));
  return `${low.endsWith(unit) ? low.slice(0, -unit.length) : low} to ${high}`;
}

function span(sec: number): string {
  if (sec < 50) return 'under a minute';
  const min = Math.round(sec / 60);
  if (min < 90) return min <= 1 ? 'a minute' : `${min} minutes`;
  const h = sec / 3600;
  return h < 48 ? `${h < 10 ? h.toFixed(1) : Math.round(h)} hours` : `${Math.round(h / 24)} days`;
}
