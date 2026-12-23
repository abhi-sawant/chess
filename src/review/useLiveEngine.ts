import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createEngine } from '../engine/createEngine';
import type { EngineId } from '../engine/engines';
import type { PvLine } from '../engine/parse';
import type { StreamHandle, UciEngine } from '../engine/uci';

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

function onVisibility(fn: () => void): () => void {
  document.addEventListener('visibilitychange', fn);
  return () => document.removeEventListener('visibilitychange', fn);
}
const usePageVisible = () => useSyncExternalStore(onVisibility, () => document.visibilityState !== 'hidden');

/**
 * One long-lived Stockfish worker for the review page. While `enabled`, it searches the given FEN and streams lines;
 * switching FEN restarts the search. It rests while the tab is hidden, and with `quiet` it stops at `QUIET_LIMIT`.
 * `probe` runs a short fixed-depth search (used by retry mode), pausing the stream.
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

  const getEngine = useCallback(() => {
    if (!engineRef.current || engineIdRef.current !== engineId) {
      void engineRef.current?.then(
        (e) => e.terminate(),
        () => undefined,
      );
      engineIdRef.current = engineId;
      engineRef.current = createEngine(engineId).then((r) => {
        if (r.notice) setState((s) => ({ ...s, notice: r.notice }));
        return r.engine;
      });
      engineRef.current.catch(() => {
        engineRef.current = null;
      });
    }
    return engineRef.current;
  }, [engineId]);

  useEffect(
    () => () => {
      void handleRef.current?.stop();
      void engineRef.current?.then(
        (e) => e.terminate(),
        () => undefined,
      );
      engineRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!enabled || !fen) {
      void handleRef.current?.stop();
      handleRef.current = null;
      setState((s) => ({ ...s, status: 'off', fen: null, lines: [] }));
      return;
    }
    // the lines found so far stay; the search goes on when the tab is shown again
    if (!visible) return;
    const key = `${fen}|${multipv}`;
    let cancelled = false;
    let handle: StreamHandle | null = null;
    let pending: PvLine[] | null = null;
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (cancelled || !pending) return;
      const lines = pending;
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
  }, [enabled, fen, multipv, getEngine, quiet, visible]);

  /** Fixed-depth evaluation of a position; resumes nothing by itself (the stream effect restarts on its own deps). */
  const probe = useCallback(
    async (probeFen: string, depth = 14): Promise<PvLine | undefined> => {
      const engine = await getEngine();
      await handleRef.current?.stop();
      const r = await engine.analyse(probeFen, { depth, multipv: 1, maxMs: 4000 });
      return r.lines[0];
    },
    [getEngine],
  );

  return { ...state, probe };
}
