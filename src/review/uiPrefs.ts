import { useCallback, useEffect, useState } from 'react';
import { prefChanged } from '../sync/prefEvents';
import { RATING_CHOICES, SPEED_CHOICES, type RatingChoice, type SpeedChoice } from './explorerGroups';

/** The colours themselves are tokens in styles.css (`data-board`). */
export const BOARD_COLORS = ['green', 'brown', 'blue', 'grey'] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];
export const isBoardColor = (v: unknown): v is BoardColor => BOARD_COLORS.includes(v as BoardColor);

/** Review-page preferences (board, live engine arrows, opt-in network features). */
export interface UiPrefs {
  sounds: boolean;
  /** best-move arrows: what a game move missed, and the best move in your own variations */
  arrows: boolean;
  /** classification badge on the moved piece */
  badges: boolean;
  /** square colours of every board */
  boardColor: BoardColor;
  /** letters and numbers along the edge of the boards */
  coordinates: boolean;
  /** arrows and badges in colours that don't rest on red against green */
  safeColors: boolean;
  evalBar: boolean;
  /** number of moves the live engine draws as arrows */
  liveLines: number;
  /** leave the evaluations and move times out of the move list */
  compactMoves: boolean;
  /** key moments: only the user's own moves */
  myMoments: boolean;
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
  boardColor: 'green',
  coordinates: true,
  safeColors: false,
  evalBar: true,
  liveLines: 3,
  compactMoves: false,
  myMoments: false,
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
    if (!isBoardColor(p.boardColor)) p.boardColor = DEFAULT_UI.boardColor;
    return p;
  } catch {
    return { ...DEFAULT_UI };
  }
}

/** Puts the look of the boards on <html>, where styles.css reads it: every board follows, none has to draw again. */
export function applyBoardLook(p: Pick<UiPrefs, 'boardColor' | 'coordinates' | 'safeColors'> = loadUi()) {
  if (typeof document === 'undefined') return;
  const { dataset } = document.documentElement;
  dataset.board = p.boardColor;
  dataset.coords = p.coordinates ? 'on' : 'off';
  dataset.palette = p.safeColors ? 'safe' : 'standard';
}

// It was changed in another tab (`key` is null when all of the site's storage was cleared).
if (typeof document !== 'undefined') {
  addEventListener('storage', (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) applyBoardLook();
  });
}

const subs = new Set<(p: UiPrefs) => void>();

export function saveUi(p: UiPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
  applyBoardLook(p);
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
