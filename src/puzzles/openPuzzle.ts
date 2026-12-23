// The training puzzle on the board, kept in localStorage per angle until it is over: a reload, a tab the phone closed
// or a look at another page doesn't lose it, and can't be used to get rid of a hard one.
import type { SolveState } from './solve';
import type { Puzzle } from './types';

const KEY = 'chess-stats:puzzle-open';
/** other angles left half-way are kept too, up to this many */
const KEEP = 8;

export interface OpenPuzzle {
  puzzle: Puzzle;
  /** fixed when the puzzle appeared */
  rated: boolean;
  /** the difficulty and colour it was picked with */
  picked: string;
  /** absent while the first move hasn't been played */
  state?: Omit<SolveState, 'puzzle'>;
  hinted: boolean;
  ms: number;
}

type Stored = [angle: string, open: OpenPuzzle][];

function read(): Stored {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Stored;
    return Array.isArray(list) ? list.filter(([, o]) => !!o?.puzzle?.id && Array.isArray(o.puzzle.moves)) : [];
  } catch {
    return [];
  }
}

export const loadOpenPuzzle = (angle: string): OpenPuzzle | undefined => read().find(([a]) => a === angle)?.[1];

/** undefined: the puzzle is over. */
export function saveOpenPuzzle(angle: string, open: OpenPuzzle | undefined): void {
  const old = read();
  const rest = old.filter(([a]) => a !== angle);
  if (!open && rest.length === old.length) return;
  if (open?.state) {
    const { puzzle: _p, ...state } = open.state as SolveState;
    open = { ...open, state };
  }
  try {
    localStorage.setItem(KEY, JSON.stringify((open ? [[angle, open], ...rest] : rest).slice(0, KEEP)));
  } catch {
    /* storage full or off: it just isn't kept */
  }
}

export const clearOpenPuzzles = () => {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing was kept then */
  }
};
