import { useSyncExternalStore } from 'react';
import { isLevel, type Level, type PlayState } from './play';

/**
 * What playing against the engine remembers, on this device: the strength chosen last and the results of the
 * endgames (`localStorage`, in the backup through `backupPrefs.ts`), and the game on the board, so that a reload keeps it (`sessionStorage`).
 */

export interface EndgameResult {
  tries: number;
  /** the goal was reached without taking a move back */
  done: boolean;
  at: string;
}
export interface PlayStore {
  level: Level;
  /** by endgame id, or `<game id>:<ply>` for one from the user's own games */
  results: Record<string, EndgameResult>;
}

const KEY = 'chess-stats:play';
const GAME_KEY = 'chess-stats:play-game';
const DEFAULT: PlayStore = { level: 1500, results: {} };

function read(): PlayStore {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlayStore>;
    return { level: isLevel(p.level) ? p.level : DEFAULT.level, results: p.results ?? {} };
  } catch {
    return DEFAULT;
  }
}

let state: PlayStore | undefined;
const subs = new Set<() => void>();
const get = () => (state ??= read());
/** Another tab may have written since: its results are read first. */
function save(change: (now: PlayStore) => PlayStore) {
  state = change(read());
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full: kept until the page is closed */
  }
  subs.forEach((f) => f());
}

export const saveLevel = (level: Level) => save((s) => ({ ...s, level }));

export function addResult(prev: EndgameResult | undefined, met: boolean, clean: boolean, at: string): EndgameResult {
  return { tries: (prev?.tries ?? 0) + 1, done: !!prev?.done || (met && clean), at };
}
export const saveResult = (id: string, met: boolean, clean: boolean) =>
  save((s) => ({
    ...s,
    results: { ...s.results, [id]: addResult(s.results[id], met, clean, new Date().toISOString()) },
  }));

function subscribe(f: () => void) {
  // a restored backup may have written since the last page that showed it
  if (!subs.size) state = undefined;
  subs.add(f);
  const other = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return;
    state = undefined;
    f();
  };
  window.addEventListener('storage', other);
  return () => {
    subs.delete(f);
    window.removeEventListener('storage', other);
  };
}
export const usePlayStore = () => useSyncExternalStore(subscribe, get);

/** The game on the board, and which position it belongs to. */
interface SavedGame {
  key: string;
  level: Level;
  state: PlayState;
}
export function saveGame(g: SavedGame | null) {
  try {
    if (g) sessionStorage.setItem(GAME_KEY, JSON.stringify(g));
    else sessionStorage.removeItem(GAME_KEY);
  } catch {
    /* only a reload would lose it */
  }
}
/** The unfinished game from this position, if that is the one this tab played last. */
export function loadGame(key: string, start: string): SavedGame | undefined {
  try {
    const g = JSON.parse(sessionStorage.getItem(GAME_KEY) ?? 'null') as SavedGame | null;
    return g?.key === key && g.state.start === start && isLevel(g.level) ? g : undefined;
  } catch {
    return undefined;
  }
}
