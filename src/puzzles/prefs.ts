import { useCallback, useEffect, useState } from 'react';
import { prefChanged } from '../sync/prefEvents';
import type { MineFilter } from './mine';

export const DIFFICULTIES = [
  { k: 'easiest', label: 'Easiest', offset: -600 },
  { k: 'easier', label: 'Easier', offset: -300 },
  { k: 'normal', label: 'Normal', offset: 0 },
  { k: 'harder', label: 'Harder', offset: 300 },
  { k: 'hardest', label: 'Hardest', offset: 600 },
] as const;
export type Difficulty = (typeof DIFFICULTIES)[number]['k'];

export interface PuzzlePrefs {
  difficulty: Difficulty;
  /** play as: any colour, or only puzzles for one side */
  color: 'any' | 'w' | 'b';
  rated: boolean;
  sounds: boolean;
  /** show the board up to two moves behind the puzzle (behind.ts) */
  behind: boolean;
  rushMode: 'rush3' | 'rush5' | 'survival';
  /** which puzzles from your own games */
  mineKind: MineFilter['kind'];
  minePhase: MineFilter['phase'];
}

const KEY = 'chess-stats:puzzles';
export const DEFAULT_PUZZLE_PREFS: PuzzlePrefs = {
  difficulty: 'normal',
  color: 'any',
  rated: true,
  sounds: true,
  behind: false,
  rushMode: 'rush3',
  mineKind: 'all',
  minePhase: 'all',
};

export function loadPuzzlePrefs(): PuzzlePrefs {
  try {
    return { ...DEFAULT_PUZZLE_PREFS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PuzzlePrefs>) };
  } catch {
    return { ...DEFAULT_PUZZLE_PREFS };
  }
}

const subs = new Set<(p: PuzzlePrefs) => void>();

export function savePuzzlePrefs(p: PuzzlePrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
  for (const s of subs) s(p);
  prefChanged();
}

export function usePuzzlePrefs(): [PuzzlePrefs, (patch: Partial<PuzzlePrefs>) => void] {
  const [p, setP] = useState(loadPuzzlePrefs);
  useEffect(() => {
    subs.add(setP);
    return () => {
      subs.delete(setP);
    };
  }, []);
  const update = useCallback((patch: Partial<PuzzlePrefs>) => savePuzzlePrefs({ ...loadPuzzlePrefs(), ...patch }), []);
  return [p, update];
}

export const difficultyOffset = (d: Difficulty) => DIFFICULTIES.find((x) => x.k === d)?.offset ?? 0;
