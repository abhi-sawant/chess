// The small preferences kept in localStorage, and the analysis board, for the backup file. Left out on purpose: the
// sign-in, the Lichess token, and what is about this browser only (its measured speed, its last backup).

/** Preferences that are one JSON object: a restore fills in the fields that were never set here. */
const OBJECTS = ['chess-stats:review-prefs', 'chess-stats:review-ui', 'chess-stats:puzzles'];
const VALUES = ['chess-stats:theme', 'chess-stats:page-size'];
const ANALYSIS = 'chess-stats:analysis';
/** The engine strength and the endgame results (`play/store.ts`): progress, so the results of both are put together. */
const PLAY = 'chess-stats:play';
const SECRET = 'lichessToken';

/** Endgame results by id: done if either has it, the higher number of tries, the later date. */
function joinPlay(theirs: Record<string, unknown>, mine: Record<string, unknown> = {}) {
  type Result = { tries: number; done: boolean; at: string };
  const list = (v: unknown) =>
    Object.entries((typeof v === 'object' && v) || {}).filter(
      (e): e is [string, Result] => typeof (e[1] as Result | null)?.tries === 'number',
    );
  const results = Object.fromEntries(list(mine.results));
  for (const [id, t] of list(theirs.results)) {
    const m = Object.hasOwn(results, id) ? results[id] : undefined;
    results[id] = m
      ? { tries: Math.max(m.tries, t.tries), done: m.done || t.done, at: m.at > t.at ? m.at : t.at }
      : { tries: t.tries, done: t.done, at: t.at };
  }
  return { ...theirs, ...mine, results };
}

export type SavedPrefs = Record<string, string>;
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** undefined where there is none: in tests, or with storage blocked. */
function browserStore(): Store | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function parse(raw: string | null): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(raw ?? 'null') as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const withoutSecret = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== SECRET));

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * A stored analysis with something to lose: `hasWork` of review/analysis.ts, which would bring the opening table into
 * the app's first download.
 */
const hasBoard = (raw: string | null) => {
  type Saved = {
    tree?: { nodes?: Record<string, { fen?: string; comment?: string }> };
    shapes?: Record<string, unknown[]>;
  };
  const { tree, shapes } = (parse(raw) ?? {}) as Saved;
  const root = tree?.nodes?.m0;
  if (!tree?.nodes || !root) return false;
  return (
    Object.keys(tree.nodes).length > 1 ||
    root.fen !== START ||
    !!root.comment ||
    Object.values(shapes ?? {}).some((s) => s.length > 0)
  );
};

export function readPrefs(store = browserStore()): SavedPrefs {
  const out: SavedPrefs = {};
  if (!store) return out;
  for (const key of [...OBJECTS, PLAY]) {
    const v = parse(store.getItem(key));
    if (v) out[key] = JSON.stringify(withoutSecret(v));
  }
  for (const key of VALUES) {
    const v = store.getItem(key);
    if (v !== null) out[key] = v;
  }
  const board = store.getItem(ANALYSIS);
  if (board && hasBoard(board)) out[ANALYSIS] = board;
  return out;
}

/** Like the rest of a restore this only adds: what was set here stays. Returns whether anything was. */
export function restorePrefs(saved: unknown, store = browserStore()): boolean {
  if (!store || typeof saved !== 'object' || saved === null) return false;
  let any = false;
  const write = (key: string, value: string) => {
    if (store.getItem(key) === value) return;
    try {
      store.setItem(key, value);
      any = true;
    } catch {
      /* full or blocked: the games matter more */
    }
  };
  for (const [key, value] of Object.entries(saved)) {
    if (typeof value !== 'string') continue;
    if (OBJECTS.includes(key)) {
      const theirs = parse(value);
      if (theirs) write(key, JSON.stringify({ ...withoutSecret(theirs), ...parse(store.getItem(key)) }));
    } else if (key === PLAY) {
      const theirs = parse(value);
      if (theirs) write(key, JSON.stringify(joinPlay(theirs, parse(store.getItem(key)))));
    } else if (VALUES.includes(key)) {
      if (store.getItem(key) === null) write(key, value);
    } else if (key === ANALYSIS && hasBoard(value) && !hasBoard(store.getItem(key))) write(key, value);
  }
  return any;
}
