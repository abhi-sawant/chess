// What this browser leaves out of the account sync. Games and usernames always sync; the rest is a choice per browser.
import { useSyncExternalStore } from 'react';

/** All puzzle progress, as `puzzleStore.clear` deletes it. */
export const PUZZLE_KINDS = ['puzzleRun', 'puzzleAttempt', 'puzzleCard', 'puzzleSet', 'setting:puzzleRating'] as const;

export const CHOICES = [
  { id: 'reviews', label: 'Reviews', parts: ['review'] },
  { id: 'notes', label: 'Notes, stars, variations and saved analyses', parts: ['annotation', 'gameMark', 'analysis'] },
  {
    id: 'puzzles',
    label: 'Puzzle progress',
    parts: PUZZLE_KINDS,
  },
  { id: 'openings', label: 'Opening practice and repertoire', parts: ['openingDrill', 'repertoire'] },
  { id: 'prefs', label: 'Board, puzzle and review preferences', parts: ['pref'] },
] as const;
export type ChoiceId = (typeof CHOICES)[number]['id'];

const KEY = 'chess-stats:sync-off';
const subs = new Set<() => void>();
const stored = () => {
  try {
    return globalThis.localStorage?.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};

const parse = (s: string) => new Set(CHOICES.map((c) => c.id).filter((id) => s.split(',').includes(id)));

/** The sync kinds, and single settings as `setting:<key>`, that are turned off. */
export function kindsOff(): ReadonlySet<string> {
  const off = parse(stored());
  return new Set(CHOICES.filter((c) => off.has(c.id)).flatMap((c) => [...c.parts]));
}

export function setChoice(id: ChoiceId, on: boolean) {
  const off = parse(stored());
  if (on) off.delete(id);
  else off.add(id);
  if (off.size) localStorage.setItem(KEY, [...off].join(','));
  else localStorage.removeItem(KEY);
  for (const s of [...subs]) s();
}

export function onChoice(fn: () => void): () => void {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}

export function useChoicesOff(): ReadonlySet<ChoiceId> {
  return parse(useSyncExternalStore(onChoice, stored));
}
