import { DEFAULT_REVIEW_METHOD, isReviewMethod, type ReviewMethod } from '../review/methods';
import { prefChanged } from '../sync/prefEvents';
import { DEFAULT_ENGINE, ENGINES, type EngineId } from './engines';
import { DEFAULT_POOL_MODE, type PoolMode } from './reviewEngine';

export interface ReviewPrefs {
  engine: EngineId;
  depth: number;
  mode: PoolMode;
  /** the default review method (Settings): every review saves all three, this picks the one shown or used */
  method: ReviewMethod;
}

const KEY = 'chess-stats:review-prefs';
export const DEPTHS = [12, 14, 16, 18, 20] as const;

export function loadPrefs(): ReviewPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReviewPrefs>;
    return {
      engine: p.engine && p.engine in ENGINES ? p.engine : DEFAULT_ENGINE,
      depth: p.depth && p.depth >= 8 && p.depth <= 30 ? p.depth : 16,
      mode: p.mode === 'balanced' || p.mode === 'maximum' ? p.mode : DEFAULT_POOL_MODE,
      method: isReviewMethod(p.method) ? p.method : DEFAULT_REVIEW_METHOD,
    };
  } catch {
    return { engine: DEFAULT_ENGINE, depth: 16, mode: DEFAULT_POOL_MODE, method: DEFAULT_REVIEW_METHOD };
  }
}

export function savePrefs(p: ReviewPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
  prefChanged();
}
