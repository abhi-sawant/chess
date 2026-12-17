import { useCallback, useEffect, useState } from 'react';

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
  /** go to the next puzzle once this one is solved (a new key: the old `autoNext` was off by default) */
  autoAdvance: boolean;
  sounds: boolean;
  rushMode: 'rush3' | 'rush5' | 'survival';
}

const KEY = 'chess-stats:puzzles';
export const DEFAULT_PUZZLE_PREFS: PuzzlePrefs = {
  difficulty: 'normal',
  color: 'any',
  rated: true,
  autoAdvance: true,
  sounds: true,
  rushMode: 'rush3',
};

export function loadPuzzlePrefs(): PuzzlePrefs {
  try {
    return { ...DEFAULT_PUZZLE_PREFS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PuzzlePrefs>) };
  } catch {
    return { ...DEFAULT_PUZZLE_PREFS };
  }
}

const subs = new Set<(p: PuzzlePrefs) => void>();

export function usePuzzlePrefs(): [PuzzlePrefs, (patch: Partial<PuzzlePrefs>) => void] {
  const [p, setP] = useState(loadPuzzlePrefs);
  useEffect(() => {
    subs.add(setP);
    return () => {
      subs.delete(setP);
    };
  }, []);
  const update = useCallback((patch: Partial<PuzzlePrefs>) => {
    const next = { ...loadPuzzlePrefs(), ...patch };
    localStorage.setItem(KEY, JSON.stringify(next));
    for (const s of subs) s(next);
  }, []);
  return [p, update];
}

export const difficultyOffset = (d: Difficulty) => DIFFICULTIES.find((x) => x.k === d)?.offset ?? 0;
