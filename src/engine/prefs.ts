import { DEFAULT_ENGINE, ENGINES, type EngineId } from './engines';

export interface ReviewPrefs {
  engine: EngineId;
  depth: number;
}

const KEY = 'chess-stats:review-prefs';
export const DEPTHS = [12, 14, 16, 18, 20] as const;

export function loadPrefs(): ReviewPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReviewPrefs>;
    return {
      engine: p.engine && p.engine in ENGINES ? p.engine : DEFAULT_ENGINE,
      depth: p.depth && p.depth >= 8 && p.depth <= 30 ? p.depth : 16,
    };
  } catch {
    return { engine: DEFAULT_ENGINE, depth: 16 };
  }
}

export function savePrefs(p: ReviewPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
}
