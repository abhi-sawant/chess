import { useCallback, useEffect, useState } from 'react';
import { prefChanged } from '../sync/prefEvents';
import { RATING_CHOICES, SPEED_CHOICES, type RatingChoice, type SpeedChoice } from './explorerGroups';

/** Review-page preferences (board, live engine arrows, opt-in network features). */
export interface UiPrefs {
  sounds: boolean;
  /** best-move arrows: what a game move missed, and the best move in your own variations */
  arrows: boolean;
  /** classification badge on the moved piece */
  badges: boolean;
  evalBar: boolean;
  /** number of moves the live engine draws as arrows */
  liveLines: number;
  /** leave the evaluations and move times out of the move list */
  compactMoves: boolean;
  autoplayMs: number;
  /** opt-in: lichess opening explorer (sends the FEN, and the rating and speed groups below) */
  explorer: boolean;
  /** whose games of the Lichess database the explorer counts */
  explorerRatings: RatingChoice;
  explorerSpeeds: SpeedChoice;
  /** opt-in: lichess tablebase for ≤7 pieces (sends only the FEN) */
  tablebase: boolean;
  lichessToken: string;
}

const KEY = 'chess-stats:review-ui';
export const DEFAULT_UI: UiPrefs = {
  sounds: true,
  arrows: true,
  badges: true,
  evalBar: true,
  liveLines: 3,
  compactMoves: false,
  autoplayMs: 1200,
  explorer: false,
  explorerRatings: 'near',
  explorerSpeeds: 'standard',
  tablebase: false,
  lichessToken: '',
};

export function loadUi(): UiPrefs {
  try {
    const p = { ...DEFAULT_UI, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<UiPrefs>) };
    // a backup of another version can bring a choice this one doesn't have
    if (!RATING_CHOICES.includes(p.explorerRatings)) p.explorerRatings = DEFAULT_UI.explorerRatings;
    if (!SPEED_CHOICES.includes(p.explorerSpeeds)) p.explorerSpeeds = DEFAULT_UI.explorerSpeeds;
    return p;
  } catch {
    return { ...DEFAULT_UI };
  }
}

const subs = new Set<(p: UiPrefs) => void>();

export function saveUi(p: UiPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
  for (const s of subs) s(p);
  prefChanged();
}

export function useUiPrefs(): [UiPrefs, (patch: Partial<UiPrefs>) => void] {
  const [p, setP] = useState(loadUi);
  useEffect(() => {
    subs.add(setP);
    return () => {
      subs.delete(setP);
    };
  }, []);
  const update = useCallback((patch: Partial<UiPrefs>) => saveUi({ ...loadUi(), ...patch }), []);
  return [p, update];
}
