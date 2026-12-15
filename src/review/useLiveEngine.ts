import { useCallback, useEffect, useRef, useState } from 'react';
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
 * One long-lived Stockfish worker for the review page. While `enabled`, it searches the
 * given FEN without a limit and streams lines; switching FEN restarts the search.
 * `probe` runs a short fixed-depth search (used by retry mode), pausing the stream.
 */
export function useLiveEngine(enabled: boolean, fen: string | null, multipv: number, engineId: EngineId) {
  const [state, setState] = useState<LiveState>({ fen: null, lines: [], status: 'off' });
  const engineRef = useRef<Promise<UciEngine> | null>(null);
  const handleRef = useRef<StreamHandle | null>(null);
  const cacheRef = useRef(new Map<string, PvLine[]>());
  const engineIdRef = useRef(engineId);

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
    let cancelled = false;
    let handle: StreamHandle | null = null;
    let pending: PvLine[] | null = null;
    let raf = 0;
    const flush = () => {
      raf = 0;
      if (cancelled || !pending) return;
      const lines = pending;
      cacheRef.current.set(`${fen}|${multipv}`, lines);
      setState((s) => ({ ...s, fen, lines, status: 'running', error: undefined }));
    };
    const cached = cacheRef.current.get(`${fen}|${multipv}`) ?? [];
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
  }, [enabled, fen, multipv, getEngine]);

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
