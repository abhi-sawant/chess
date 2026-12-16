export type EngineId = 'lite' | 'lite-mt' | 'full';

export interface EngineInfo {
  id: EngineId;
  label: string;
  description: string;
  sizeMB: number;
  file: string; // js file under /engines/, the .wasm sits beside it
  /** needs SharedArrayBuffer, i.e. cross-origin isolation */
  needsIsolation: boolean;
  /** must be downloaded by the user before first use */
  optIn: boolean;
}

export const ENGINES: Record<EngineId, EngineInfo> = {
  lite: {
    id: 'lite',
    label: 'Stockfish 19 Lite',
    description: 'Single thread, loads instantly. Recommended.',
    sizeMB: 1.7,
    file: 'stockfish-19-lite-single.js',
    needsIsolation: false,
    optIn: false,
  },
  'lite-mt': {
    id: 'lite-mt',
    label: 'Stockfish 19 Lite (multi-thread)',
    description: 'For the live engine panel. Slower than Lite for reviews, which already use several cores.',
    sizeMB: 1.6,
    file: 'stockfish-19-lite.js',
    needsIsolation: true,
    optIn: false,
  },
  full: {
    id: 'full',
    label: 'Stockfish 19 Full NNUE',
    description: 'Strongest evaluation. One-time ~94 MB download, then cached locally.',
    sizeMB: 94,
    file: 'stockfish-19-single.js',
    needsIsolation: false,
    optIn: true,
  },
};

export const DEFAULT_ENGINE: EngineId = 'lite';

export const engineBase = () => `${import.meta.env.BASE_URL}engines/`;
export const engineJsUrl = (id: EngineId) => engineBase() + ENGINES[id].file;
export const engineWasmUrl = (id: EngineId) => engineJsUrl(id).replace(/\.js$/, '.wasm');

export function isIsolated(): boolean {
  return typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
}

/** Why an engine can't be selected right now, or null if it can. */
export function unavailableReason(id: EngineId): string | null {
  if (ENGINES[id].needsIsolation && !isIsolated()) {
    return 'This page is not cross-origin isolated (the host must send COOP/COEP headers).';
  }
  return null;
}
