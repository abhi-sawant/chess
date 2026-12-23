import { cachedWasmBlobUrl } from './fetchEngine';
import { engineJsUrl, ENGINES, type EngineId } from './engines';
import { parseBestmove, parseInfo, sideToMove, type AnalysisResult, type PvLine } from './parse';

export interface AnalyseOptions {
  depth?: number;
  movetimeMs?: number;
  /** stop after this many nodes even if `depth` is not reached: a few positions would otherwise take most of the time */
  nodes?: number;
  /** safety cap per position when searching by depth */
  maxMs?: number;
  multipv?: number;
  /** moves (UCI) played from `fen`: the search is of the position after them, and knows which ones it repeats */
  moves?: string[];
  /** play at this strength (`UCI_Elo`, Stockfish's own scale from 1320) instead of its best: `bestmove` is then the
   * move chosen at that strength */
  elo?: number;
}

export interface StreamOptions {
  multipv?: number;
  /** called with the latest lines (best first) whenever the engine reports */
  onUpdate: (lines: PvLine[]) => void;
  /** stop at this depth or after this time, whichever comes first; without a limit it searches until stopped */
  limit?: { depth: number; ms: number };
  /** the search ended by itself, at its limit */
  onDone?: () => void;
  /** the engine crashed or stopped answering: this one is of no more use */
  onError?: (err: Error) => void;
}

export interface StreamHandle {
  /** stop searching; resolves once the engine is idle again */
  stop(): Promise<void>;
}

export interface Analyser {
  analyse(fen: string, opts: AnalyseOptions): Promise<AnalysisResult>;
  /** forget everything learned so far (hash table, move statistics) before an unrelated position */
  newGame?(): Promise<void>;
  stop(): void;
  terminate(): void;
}

/** An engine this far past the time a search may take is asked to stop, */
export const OVERDUE_MS = 30_000;
/** and given up on when it still says nothing (a computer that slept also passes the first limit, but then answers). */
export const STOP_MS = 15_000;

/** Thin promise wrapper over a Stockfish WASM Web Worker speaking UCI. */
export class UciEngine implements Analyser {
  private worker: Worker;
  private listeners = new Set<(line: string) => void>();
  private errorListeners = new Set<(err: Error) => void>();
  private chain: Promise<unknown> = Promise.resolve();
  private multipv = 1;
  private elo: number | undefined;
  /** set once the worker has crashed, gone silent or been terminated: nothing asked of it later is answered */
  private broken: Error | null = null;

  private constructor(worker: Worker) {
    this.worker = worker;
    worker.onmessage = (e) => {
      if (typeof e.data !== 'string') return;
      for (const l of [...this.listeners]) l(e.data);
    };
    worker.onerror = (e) => {
      const err = new Error(
        e.message && e.message !== 'undefined' ? e.message : 'The engine worker crashed or failed to start.',
      );
      this.fail(err);
    };
  }

  private fail(err: Error) {
    this.broken ??= err;
    for (const l of [...this.errorListeners]) l(err);
  }

  /** After a stop was sent: gives up on the engine when the search has not `settled` by then. */
  private expectStop(settled: () => boolean): void {
    setTimeout(() => {
      if (!settled()) this.fail(new Error('The engine stopped answering.'));
    }, STOP_MS);
  }

  static async create(id: EngineId, opts: { threads?: number; hashMB?: number } = {}): Promise<UciEngine> {
    const start = async (url: string) => {
      const eng = new UciEngine(new Worker(url));
      try {
        await eng.handshake(opts);
        return eng;
      } catch (e) {
        const crashed = !!eng.broken;
        eng.terminate();
        throw Object.assign(e as Error, { crashed });
      }
    };
    if (!ENGINES[id].optIn) return start(engineJsUrl(id));

    const wasm = await cachedWasmBlobUrl(id);
    if (!wasm) throw new Error('This engine has not been downloaded yet.');
    const hash = '#' + encodeURIComponent(wasm); // engine reads its wasm location from the hash
    try {
      // A script that comes from the service worker's precache loses the hash, and the engine then downloads the whole
      // wasm again. The precache has no address with a query, so this one comes from the server.
      return await start(`${engineJsUrl(id)}?own${hash}`);
    } catch (e) {
      if (!(e as { crashed?: boolean }).crashed) throw e;
      // no connection: the precached copy, as a blob, which keeps the hash
      const res = await fetch(engineJsUrl(id)).catch(() => null);
      if (!res?.ok) throw e;
      const script = URL.createObjectURL(new Blob([await res.blob()], { type: 'text/javascript' }));
      return await start(script + hash).finally(() => URL.revokeObjectURL(script));
    } finally {
      setTimeout(() => URL.revokeObjectURL(wasm), 60_000);
    }
  }

  private send(cmd: string) {
    this.worker.postMessage(cmd);
  }

  private waitFor(match: (line: string) => boolean, timeoutMs = 30_000): Promise<void> {
    if (this.broken) return Promise.reject(this.broken);
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(t);
        this.listeners.delete(fn);
        this.errorListeners.delete(onErr);
      };
      const t = setTimeout(() => {
        done();
        reject(new Error('Engine timed out'));
      }, timeoutMs);
      const fn = (line: string) => {
        if (match(line)) {
          done();
          resolve();
        }
      };
      const onErr = (err: Error) => {
        done();
        reject(err);
      };
      this.listeners.add(fn);
      this.errorListeners.add(onErr);
    });
  }

  private async handshake(opts: { threads?: number; hashMB?: number }) {
    const uciok = this.waitFor((l) => l === 'uciok', 120_000); // big wasm can take a while to compile
    this.send('uci');
    await uciok;
    this.send(`setoption name Hash value ${opts.hashMB ?? 64}`);
    if (opts.threads && opts.threads > 1) this.send(`setoption name Threads value ${opts.threads}`);
    await this.ready();
  }

  private async ready() {
    const ok = this.waitFor((l) => l === 'readyok');
    this.send('isready');
    await ok;
  }

  analyse(fen: string, opts: AnalyseOptions): Promise<AnalysisResult> {
    const run = () => this.run(fen, opts);
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  newGame(): Promise<void> {
    const run = async () => {
      this.send('ucinewgame');
      await this.ready();
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  private async run(fen: string, opts: AnalyseOptions): Promise<AnalysisResult> {
    if (this.broken) throw this.broken;
    const mpv = Math.max(1, opts.multipv ?? 1);
    if (mpv !== this.multipv) {
      this.send(`setoption name MultiPV value ${mpv}`);
      this.multipv = mpv;
    }
    if (opts.elo !== this.elo) {
      this.send(`setoption name UCI_LimitStrength value ${opts.elo !== undefined}`);
      if (opts.elo !== undefined) this.send(`setoption name UCI_Elo value ${opts.elo}`);
      this.elo = opts.elo;
    }
    const moves = opts.moves ?? [];
    const white = (sideToMove(fen) === 'w') === (moves.length % 2 === 0);
    const byRank = new Map<number, PvLine>();
    const limitMs = opts.movetimeMs || (opts.maxMs ?? 10_000);
    return new Promise<AnalysisResult>((resolve, reject) => {
      let settled = false;
      const end = () => {
        settled = true;
        clearTimeout(overdue);
        this.listeners.delete(fn);
        this.errorListeners.delete(onErr);
      };
      const overdue = setTimeout(() => {
        this.send('stop');
        this.expectStop(() => settled);
      }, limitMs + OVERDUE_MS);
      const onErr = (err: Error) => {
        end();
        reject(err);
      };
      this.errorListeners.add(onErr);
      const fn = (line: string) => {
        const info = parseInfo(line, white);
        if (info) {
          const prev = byRank.get(info.multipv);
          if (!prev || info.depth >= prev.depth) byRank.set(info.multipv, info);
          return;
        }
        const bm = parseBestmove(line);
        if (bm !== undefined) {
          end();
          resolve({ lines: [...byRank.values()].sort((a, b) => a.multipv - b.multipv), bestmove: bm });
        }
      };
      this.listeners.add(fn);
      this.send(`position fen ${fen}${moves.length ? ` moves ${moves.join(' ')}` : ''}`);
      this.send(
        opts.movetimeMs
          ? `go movetime ${opts.movetimeMs}`
          : `go depth ${opts.depth ?? 16}${opts.nodes ? ` nodes ${opts.nodes}` : ''} movetime ${limitMs}`,
      );
    });
  }

  /** Search one position for `ms` and report how many nodes that took (speed test). */
  async countNodes(fen: string, ms: number): Promise<number> {
    let nodes = 0;
    const fn = (line: string) => {
      const m = /^info .*\bnodes (\d+)/.exec(line);
      if (m) nodes = Math.max(nodes, Number(m[1]));
    };
    this.listeners.add(fn);
    try {
      await this.analyse(fen, { movetimeMs: ms, multipv: 3 });
    } finally {
      this.listeners.delete(fn);
    }
    return nodes;
  }

  /** Streaming search for live analysis, open-ended (`go infinite`) without a `limit`. Queued behind any running search. */
  analyseStream(fen: string, opts: StreamOptions): StreamHandle {
    let cancelled = false;
    let started = false;
    let ended = false;
    let finished!: () => void;
    const done = new Promise<void>((r) => {
      finished = r;
    });
    const run = () => {
      if (cancelled) {
        finished();
        return done;
      }
      if (this.broken) {
        ended = true;
        finished();
        opts.onError?.(this.broken);
        return done;
      }
      started = true;
      const mpv = Math.max(1, opts.multipv ?? 1);
      if (mpv !== this.multipv) {
        this.send(`setoption name MultiPV value ${mpv}`);
        this.multipv = mpv;
      }
      const white = sideToMove(fen) === 'w';
      const byRank = new Map<number, PvLine>();
      const end = () => {
        ended = true;
        this.listeners.delete(fn);
        this.errorListeners.delete(onErr);
        finished();
      };
      const onErr = (err: Error) => {
        end();
        opts.onError?.(err);
      };
      const fn = (line: string) => {
        const info = parseInfo(line, white);
        if (info) {
          if (info.multipv > mpv) return;
          // a new iteration starts: drop deeper-rank lines from the previous depth only when replaced
          byRank.set(info.multipv, info);
          if (!cancelled) opts.onUpdate([...byRank.values()].sort((a, b) => a.multipv - b.multipv));
          return;
        }
        if (parseBestmove(line) !== undefined) {
          end();
          if (!cancelled) opts.onDone?.();
        }
      };
      this.listeners.add(fn);
      this.errorListeners.add(onErr);
      this.send(`position fen ${fen}`);
      this.send(opts.limit ? `go depth ${opts.limit.depth} movetime ${opts.limit.ms}` : 'go infinite');
      if (cancelled) this.send('stop');
      return done;
    };
    this.chain = this.chain.then(run, run).catch(() => undefined);
    return {
      stop: () => {
        if (!cancelled) {
          cancelled = true;
          // a search that ended by itself must not stop the one that came after it
          if (!started) finished();
          else if (!ended) {
            this.send('stop');
            this.expectStop(() => ended);
          }
        }
        return done;
      },
    };
  }

  stop() {
    this.send('stop');
  }

  terminate() {
    this.worker.terminate();
    // whoever still waits for an answer is told that none will come
    this.fail(new Error('The engine was stopped.'));
    this.listeners.clear();
    this.errorListeners.clear();
  }
}
