import { useSyncExternalStore } from 'react';
import { ENGINES } from './engines';
import { downloadEngine, isEngineCached, removeEngine } from './fetchEngine';

/** The download of the Full engine, outside React: it goes on, and shows its progress, when the user changes pages. */
export interface EngineDownload {
  /** on this device; null until that is known */
  cached: boolean | null;
  progress: { loaded: number; total: number } | null;
  error: string;
}

export function createEngineDownload(io: {
  download: (onProgress: (loaded: number, total: number) => void, signal: AbortSignal) => Promise<void>;
  isCached: () => Promise<boolean>;
  remove: () => Promise<void>;
  size: number;
}) {
  let state: EngineDownload = { cached: null, progress: null, error: '' };
  let ctrl: AbortController | null = null;
  const subs = new Set<() => void>();
  const set = (patch: Partial<EngineDownload>) => {
    state = { ...state, ...patch };
    for (const s of [...subs]) s();
  };
  return {
    getState: () => state,
    subscribe: (fn: () => void) => {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    /** look whether the engine is on the device */
    async check() {
      if (ctrl) return;
      const cached = await io.isCached().catch(() => false);
      if (!ctrl && cached !== state.cached) set({ cached });
    },
    /** Resolves with true once the engine is on the device; false when cancelled, failed or already being downloaded. */
    async start(): Promise<boolean> {
      if (ctrl) return false;
      const mine = new AbortController();
      ctrl = mine;
      set({ progress: { loaded: 0, total: io.size }, error: '' });
      try {
        await io.download((loaded, total) => ctrl === mine && set({ progress: { loaded, total } }), mine.signal);
        if (mine.signal.aborted) {
          // cancelled in the last moment, while it was being saved
          await io.remove();
          return false;
        }
        set({ cached: true });
        return true;
      } catch (e) {
        if (!mine.signal.aborted) set({ error: (e as Error).message || 'The download failed.' });
        return false;
      } finally {
        if (ctrl === mine) {
          ctrl = null;
          set({ progress: null });
        }
      }
    },
    cancel() {
      if (!ctrl) return;
      ctrl.abort();
      ctrl = null;
      set({ progress: null });
    },
    async remove() {
      await io.remove();
      set({ cached: false });
    },
  };
}

export const fullEngine = createEngineDownload({
  download: (onProgress, signal) => downloadEngine('full', onProgress, signal),
  isCached: () => isEngineCached('full'),
  remove: () => removeEngine('full'),
  size: ENGINES.full.sizeMB * 1_048_576,
});

export const useFullEngine = () => useSyncExternalStore(fullEngine.subscribe, fullEngine.getState);
