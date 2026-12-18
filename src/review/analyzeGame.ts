import { Chess } from 'chess.js';
import type { Game } from '../db/schema';
import type { Analyser } from '../engine/uci';
import type { PlyAnalysis } from './types';

/** plies of each principal variation kept in the stored review */
export const MAX_PV = 20;

export interface PositionOptions {
  depth: number;
  multipv: number;
  /** node limit per position, see `reviewLimits` */
  nodes?: number;
  maxMs?: number;
}

export interface AnalyzeOptions extends PositionOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** FENs for every position of the game: index 0 = start, index i = after i moves. */
export function gameFens(moves: string[]): string[] {
  const c = new Chess();
  const fens = [c.fen()];
  for (const san of moves) {
    c.move(san);
    fens.push(c.fen());
  }
  return fens;
}

function terminalWin(fen: string): number | undefined {
  const c = new Chess(fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? 0 : 100;
  if (c.isStalemate() || c.isInsufficientMaterial()) return 50;
  return undefined;
}

export class AbortError extends Error {
  constructor() {
    super('Review cancelled');
    this.name = 'AbortError';
  }
}

export async function analysePosition(fen: string, engine: Analyser, opts: PositionOptions): Promise<PlyAnalysis> {
  const term = terminalWin(fen);
  if (term !== undefined) return { fen, lines: [], terminalWhiteWin: term };
  const { depth, multipv, nodes, maxMs } = opts;
  const r = await engine.analyse(fen, { depth, multipv, nodes, maxMs });
  // keep full-ish PVs so the review can show the whole best line; drop search stats
  return {
    fen,
    lines: r.lines.map((l) => ({
      multipv: l.multipv,
      depth: l.depth,
      cp: l.cp,
      mate: l.mate,
      pv: l.pv.slice(0, MAX_PV),
    })),
  };
}

/**
 * One game being analysed by any number of engines. Engines claim short runs of consecutive positions, so a long
 * game never keeps one engine busy while the others have nothing to do.
 */
export class GameWork {
  readonly fens: string[];
  private plies: PlyAnalysis[] = [];
  private next = 0;
  /** runs handed back by an engine that could not start, given out again first */
  private returned: [number, number][] = [];
  done = 0;
  failed = false;

  constructor(moves: string[]) {
    this.fens = gameFens(moves);
  }

  get total() {
    return this.fens.length;
  }
  /** positions no engine has claimed yet */
  get unclaimed() {
    return this.failed ? 0 : this.fens.length - this.next + this.returned.reduce((a, [f, t]) => a + t - f, 0);
  }
  get complete() {
    return !this.failed && this.done === this.fens.length;
  }

  /** Take the next `size` positions; returns [from, to). */
  claim(size: number): [number, number] {
    const back = this.returned.shift();
    if (back) return back;
    const from = this.next;
    this.next = Math.min(this.fens.length, from + size);
    return [from, this.next];
  }

  /** Give a claimed run back untouched, for another engine. */
  release(part: [number, number]): void {
    if (part[1] > part[0]) this.returned.push(part);
  }

  /** Analyse a claimed run. Stops early when another engine failed the game. Throws AbortError on cancel. */
  async run(
    [from, to]: [number, number],
    engine: Analyser,
    opts: PositionOptions,
    signal: AbortSignal | undefined,
    onPosition: () => void,
  ): Promise<void> {
    const onAbort = () => engine.stop();
    signal?.addEventListener('abort', onAbort);
    try {
      // results must not depend on which game this engine happened to see before, and stale entries cost time
      await engine.newGame?.();
      for (let i = from; i < to && !this.failed; i++) {
        if (signal?.aborted) throw new AbortError();
        const ply = await analysePosition(this.fens[i], engine, opts);
        if (signal?.aborted) throw new AbortError();
        if (this.failed) return;
        this.plies[i] = ply;
        this.done++;
        onPosition();
      }
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  result(): PlyAnalysis[] {
    return this.plies;
  }
}

const CHUNK = 10;
const MIN_CHUNK = 4;

/**
 * How many positions an engine takes at a time. Neighbouring positions share search results, so runs are long while
 * there is plenty to do, and shrink near the end so every engine finishes at about the same time.
 */
export function chunkSize(unclaimed: number, engines: number, moreGames: boolean): number {
  if (moreGames) return CHUNK;
  return Math.max(MIN_CHUNK, Math.min(CHUNK, Math.ceil(unclaimed / (2 * engines))));
}

/** Analyse one game, sharing its positions between the given engines. */
export async function analyzeGame(
  game: Pick<Game, 'moves'>,
  engine: Analyser | Analyser[],
  opts: AnalyzeOptions,
): Promise<PlyAnalysis[]> {
  const engines = Array.isArray(engine) ? engine : [engine];
  const work = new GameWork(game.moves);
  await Promise.all(
    engines.map(async (e) => {
      try {
        while (work.unclaimed > 0) {
          const part = work.claim(chunkSize(work.unclaimed, engines.length, false));
          await work.run(part, e, opts, opts.signal, () => opts.onProgress?.(work.done, work.total));
        }
      } catch (err) {
        work.failed = true; // the other engines stop after their current position
        throw err;
      }
    }),
  );
  return work.result();
}
