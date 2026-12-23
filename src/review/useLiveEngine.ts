import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createEngine } from '../engine/createEngine';
import type { EngineId } from '../engine/engines';
import type { PvLine } from '../engine/parse';
import type { StreamHandle, UciEngine } from '../engine/uci';
import { endedWhiteWin } from './moves';

export interface LiveState {
  fen: string | null;
  lines: PvLine[];
  status: 'off' | 'loading' | 'running' | 'error';
  error?: string;
  notice?: string;
}

/**
 * Where a search that only feeds the eval bar and the best-move arrow stops: a processor core running for as long as the
 * page is open drains a phone. One asked for by hand (live engine) goes on.
 */
const QUIET_LIMIT = { depth: 24, ms: 10_000 };

/** An engine that crashes this often in `CRASH_MS` is not started again until the position changes. */
const MAX_CRASHES = 2;
const CRASH_MS = 60_000;

/**
 * Whether new lines may take the place of those found earlier for the same position: a search that starts over must
 * not show less than was already known.
 */
export function atLeastAsDeep(next: PvLine[], old: PvLine[] | undefined): boolean {
  if (!old?.length) return true;
  const a = next[0]?.depth ?? 0;
  const b = old[0].depth;
  return a > b || (a === b && next.length >= old.length);
}

/**
 * What `ask` gets from an engine. One that breaks goes to `drop`, which says whether another may be tried; the second
 * failure is the answer.
 */
export async function askTwice<E, T>(
  open: () => Promise<E>,
  ask: (engine: E) => Promise<T>,
  drop: (engine: E) => Promise<boolean>,
): Promise<T> {
  const first = await open();
  try {
    return await ask(first);
  } catch (e) {
    if (!(await drop(first))) throw e;
  }
  const second = await open();
  try {
    return await ask(second);
  } catch (e) {
    await drop(second);
    throw e;
  }
}

function onVisibility(fn: () => void): () => void {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
}
export const usePageVisible = () => useSyncExternalStore(onVisibility, () => document.visibilityState !== 'hidden');

/**
 * One long-lived Stockfish worker for the review page. While `enabled`, it searches the given FEN and streams lines;
 * switching FEN restarts the search. It rests while the tab is hidden, and with `quiet` it stops at `QUIET_LIMIT`.
 * `probe` runs a short fixed-depth search (used by retry mode), pausing the stream. An engine that crashes is replaced.
 */
export function useLiveEngine(
  enabled: boolean,
  fen: string | null,
  multipv: number,
  engineId: EngineId,
  quiet = false,
) {
  const [state, setState] = useState<LiveState>({ fen: null, lines: [], status: 'off' });
  const engineRef = useRef<Promise<UciEngine> | null>(null);
  const handleRef = useRef<StreamHandle | null>(null);
  const cacheRef = useRef(new Map<string, PvLine[]>());
  /** the searches that reached `QUIET_LIMIT`: their lines are kept, so they needn't run again */
  const doneRef = useRef(new Set<string>());
  const engineIdRef = useRef(engineId);
  const visible = usePageVisible();
  /** goes up when the engine crashed and the search has to start again on a new one */
  const [restart, setRestart] = useState(0);
  const crashesRef = useRef<number[]>([]);

  const getEngine = useCallback(() => {
    if (!engineRef.current || engineIdRef.current !== engineId) {
      void engineRef.current?.then(
        (e) => e.terminate(),
        () => undefined,
      );
      engineIdRef.current = engineId;
      engineRef.current = createEngine(engineId).then((r) => {
        setState((s) => (s.notice === r.notice ? s : { ...s, notice: r.notice }));
        return r.engine;
      });
      engineRef.current.catch(() => {
        engineRef.current = null;
      });
    }
    return engineRef.current;
  }, [engineId]);

  /** the page was left: an engine started now would never be stopped */
  const goneRef = useRef(false);

  /** Throw a broken engine away. Once this is done `getEngine` starts another; false when the page was left. */
  const drop = useCallback(async (engine: UciEngine): Promise<boolean> => {
    engine.terminate();
    const held = engineRef.current;
    const now = await held?.catch(() => undefined);
    if (now === engine && engineRef.current === held) engineRef.current = null;
    return !goneRef.current;
  }, []);

  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
      void handleRef.current?.stop();
      void engineRef.current?.then(
        (e) => e.terminate(),
        () => undefined,
      );
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!enabled || !fen) {
      void handleRef.current?.stop();
      handleRef.current = null;
      setState((s) => ({ ...s, status: 'off', fen: null, lines: [] }));
      return;
    }
    // nothing to search: an engine gives no line for a finished game
    if (endedWhiteWin(fen) !== undefined) {
      void handleRef.current?.stop();
      handleRef.current = null;
      setState((s) => ({ ...s, status: 'running', fen, lines: [], error: undefined }));
      return;
    }
    // the lines found so far stay; the search goes on when the tab is shown again
    if (!visible) return;
    const key = `${engineId}|${fen}|${multipv}`; // another engine's depth is no measure for this one's
    let cancelled = false;
    let handle: StreamHandle | null = null;
    let pending: PvLine[] | null = null;
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (cancelled || !pending) return;
      const lines = pending;
      if (!atLeastAsDeep(lines, cacheRef.current.get(key))) return;
      cacheRef.current.set(key, lines);
      setState((s) => ({ ...s, fen, lines, status: 'running', error: undefined }));
    };
    const cached = cacheRef.current.get(key) ?? [];
    if (quiet && cached.length && doneRef.current.has(key)) {
      setState((s) => ({ ...s, fen, lines: cached, status: 'running', error: undefined }));
      return;
    }
    setState((s) => ({ ...s, fen, lines: cached, status: s.status === 'running' ? 'running' : 'loading' }));
    // small debounce so holding an arrow key doesn't start a search per position
    const t = setTimeout(() => {
      getEngine().then(
        (engine) => {
          if (cancelled) return;
          void handleRef.current?.stop();
          handle = engine.analyseStream(fen, {
            multipv,
            onUpdate: (lines) => {
              pending = lines;
              if (!raf) raf = requestAnimationFrame(flush);
            },
            limit: quiet ? QUIET_LIMIT : undefined,
            onDone: () => doneRef.current.add(key),
            onError: (e) => {
              if (cancelled) return;
              const dropped = drop(engine);
              const now = Date.now();
              crashesRef.current = [...crashesRef.current.filter((t) => now - t < CRASH_MS), now];
              if (crashesRef.current.length <= MAX_CRASHES) void dropped.then(() => setRestart((n) => n + 1));
              else setState((s) => ({ ...s, status: 'error', error: e.message }));
            },
          });
          handleRef.current = handle;
          setState((s) => ({ ...s, status: 'running' }));
        },
        (e: Error) => {
          if (!cancelled) setState((s) => ({ ...s, status: 'error', error: e.message || 'Engine failed to start' }));
        },
      );
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (raf) cancelAnimationFrame(raf);
      void handle?.stop();
    };
  }, [enabled, fen, multipv, engineId, getEngine, drop, quiet, visible, restart]);

  /** Fixed-depth evaluation of a position; resumes nothing by itself (the stream effect restarts on its own deps). */
  const probe = useCallback(
    (probeFen: string, depth = 14): Promise<PvLine | undefined> =>
      askTwice(
        getEngine,
        async (engine) => {
          await handleRef.current?.stop();
          return (await engine.analyse(probeFen, { depth, multipv: 1, maxMs: 4000 })).lines[0];
        },
        drop,
      ),
    [getEngine, drop],
  );

  return { ...state, probe };
}
