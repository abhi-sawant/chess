import { Chess, DEFAULT_POSITION } from 'chess.js';
import type { Shape } from '../db/schema';
import type { Analyser } from '../engine/uci';
import { openingAt } from '../openings/detectOpening';
import { analysePosition, type PositionOptions } from './analyzeGame';
import { reviewMove } from './buildReview';
import { DEFAULT_REVIEW_METHOD, type ReviewMethod } from './methods';
import { exportPgn } from './pgnExport';
import { setupFromFen, setupToFen, type Setup } from './setup';
import { fromMoves, ROOT, type MoveTree, type TreeNode } from './tree';
import type { MoveReview, PlyAnalysis } from './types';

/** The analysis board: a free move tree (no game behind it) whose positions are evaluated as moves are played. */

export interface SavedAnalysis {
  tree: MoveTree;
  nodeId: string;
  shapes: Record<string, Shape[]>;
  /** the PGN tags of a pasted game, given back by Copy PGN */
  tags?: Record<string, string>;
}

const KEY = 'chess-stats:analysis';
/** the position the board was left at, apart from the moves: stepping never writes them */
const AT_KEY = 'chess-stats:analysis-at';

/** the position being set up, so that a reload keeps it */
const SETUP_KEY = 'chess-stats:analysis-setup';

/** the analyses that links to other positions replaced, newest first */
export const KEPT_KEY = 'chess-stats:analysis-kept';
/** the oldest one goes when there are more */
const MAX_KEPT = 5;
/** together, in characters: the analysis on the board needs room in the storage too */
const KEPT_ROOM = 2_000_000;

/** An analysis without moves, from the start of a game or from the given position. */
export const emptyAnalysis = (fen?: string): SavedAnalysis => ({
  tree: fromMoves([], fen),
  nodeId: ROOT,
  shapes: {},
});

/** There is something to lose: moves, a position of the user's own, a comment or a drawing. */
export const hasWork = (a: SavedAnalysis) => a.tree.nodes[ROOT].fen !== DEFAULT_POSITION || hasMoves(a);

/** The same without the position itself, which a link brings back. */
export const hasMoves = ({ tree, shapes }: SavedAnalysis) =>
  Object.keys(tree.nodes).length > 1 || !!tree.nodes[ROOT].comment || Object.values(shapes).some((s) => s.length > 0);

/** Moves or comments in `now` that `before` doesn't have: going back to `before` would lose them. */
export const addedSince = (before: SavedAnalysis, now: SavedAnalysis) =>
  Object.values(now.tree.nodes).some((n) => {
    const old = before.tree.nodes[n.id] as TreeNode | undefined;
    return (n.id !== ROOT && old?.fen !== n.fen) || (!!n.comment && old?.comment !== n.comment);
  });

/** The analysis this tab last read or wrote: as stored, and its parts to tell a change by. */
let synced: { raw: string | null; tree?: MoveTree; shapes?: SavedAnalysis['shapes'] } = { raw: null };

export function loadAnalysis(): SavedAnalysis {
  let out: SavedAnalysis | undefined;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    const s = JSON.parse(raw ?? 'null') as SavedAnalysis | null;
    if (s?.tree.nodes[ROOT]) {
      const at = [localStorage.getItem(AT_KEY), s.nodeId].find((id) => !!id && id in s.tree.nodes);
      out = { tree: s.tree, nodeId: at ?? ROOT, shapes: s.shapes ?? {}, tags: s.tags };
    }
  } catch {
    /* unreadable: start empty */
  }
  out ??= emptyAnalysis();
  synced = { raw, tree: out.tree, shapes: out.shapes };
  return out;
}

/**
 * Saves the analysis. The moves are written only when they or the drawings changed, so a tab that is only stepping
 * through an older copy can't put it over what another tab has saved since.
 */
export function saveAnalysis(a: SavedAnalysis) {
  try {
    localStorage.setItem(AT_KEY, a.nodeId);
    if (a.tree === synced.tree && a.shapes === synced.shapes) return;
    const raw = JSON.stringify(a);
    localStorage.setItem(KEY, raw);
    synced = { raw, tree: a.tree, shapes: a.shapes };
  } catch {
    /* storage full: the board still works, it just isn't remembered */
  }
}

/** Where a link to `fen` leads: to that position in the analysis when it is there, else to a new analysis of it. */
export function openPosition(a: SavedAnalysis, fen: string): { state: SavedAnalysis; found: boolean } {
  const { nodes } = a.tree;
  const id = nodes[ROOT].fen === fen ? ROOT : Object.keys(nodes).find((k) => nodes[k].fen === fen);
  return id ? { state: { ...a, nodeId: id }, found: true } : { state: emptyAnalysis(fen), found: false };
}

/** What was on the board before links opened other positions, newest first; each waits until it is opened or removed. */
export function loadKept(): SavedAnalysis[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEPT_KEY) ?? '[]') as SavedAnalysis[];
    return list.filter((a) => a.tree.nodes[a.nodeId]);
  } catch {
    return [];
  }
}

/** Saves the newest of `list`, as many as fit, and returns those. */
export function saveKept(list: SavedAnalysis[]): SavedAnalysis[] {
  for (let n = Math.min(list.length, MAX_KEPT); n > 0; n--) {
    const raw = JSON.stringify(list.slice(0, n));
    if (n > 1 && raw.length > KEPT_ROOM) continue;
    try {
      localStorage.setItem(KEPT_KEY, raw);
      return list.slice(0, n);
    } catch {
      /* storage full: try without the oldest */
    }
  }
  try {
    localStorage.removeItem(KEPT_KEY);
  } catch {
    /* storage blocked */
  }
  return [];
}

const NO_TAGS = { Event: 'Analysis', Site: '?', Date: '????.??.??', Round: '?', White: '?', Black: '?', Result: '*' };

/** The analysis as PGN, with its variations, comments and drawings. */
export function analysisPgn({ tree, shapes, tags = NO_TAGS }: SavedAnalysis): string {
  const { fen } = tree.nodes[ROOT];
  const all = Object.entries(tags).filter(([k]) => !/^(FEN|SetUp)$/i.test(k));
  if (fen !== DEFAULT_POSITION) all.push(['SetUp', '1'], ['FEN', fen]);
  const pgn = all.map(([k, v]) => `[${k} "${v.replace(/[\\"]/g, '\\$&').replace(/\s+/g, ' ')}"]`).join('\n');
  return exportPgn({ pgn, tree, shapes, review: null, clocks: null });
}

export function loadSetup(): Setup | null {
  try {
    const fen = localStorage.getItem(SETUP_KEY);
    return fen ? setupFromFen(fen) : null;
  } catch {
    return null;
  }
}

/** Null when no position is being set up. */
export function saveSetup(s: Setup | null) {
  try {
    if (s) localStorage.setItem(SETUP_KEY, setupToFen(s));
    else localStorage.removeItem(SETUP_KEY);
  } catch {
    /* storage full: only a reload would lose it */
  }
}

/** The analysis another tab has saved since this one last read or wrote it, at this tab's position if it still exists. */
export function changedElsewhere(nodeId: string): SavedAnalysis | undefined {
  try {
    if (localStorage.getItem(KEY) === synced.raw) return undefined;
  } catch {
    return undefined;
  }
  const a = loadAnalysis();
  return a.tree.nodes[nodeId] ? { ...a, nodeId } : a;
}

/**
 * Evaluates positions one after another, always taking the first one in the wanted list that has no result yet. So
 * the list can change (and be reordered) while the engine works.
 */
export class PositionQueue {
  private wanted: string[] = [];
  private engine: Analyser | undefined;
  private running = false;
  private disposed = false;

  constructor(
    private deps: {
      open: () => Promise<Analyser>;
      opts: PositionOptions;
      has: (fen: string) => boolean;
      onResult: (ply: PlyAnalysis) => void;
      onError: (e: Error) => void;
    },
  ) {}

  want(fens: string[]) {
    this.wanted = fens;
    void this.run();
  }

  private next = () => this.wanted.find((f) => !this.deps.has(f));

  private async run() {
    if (this.running || this.disposed) return;
    this.running = true;
    try {
      while (this.next() !== undefined) {
        if (!this.engine) {
          const engine = await this.deps.open();
          if (this.disposed) {
            engine.terminate();
            return;
          }
          this.engine = engine;
        }
        const fen = this.next(); // the list may have changed while the engine was loading
        if (fen === undefined) break;
        const ply = await analysePosition(fen, this.engine, this.deps.opts);
        if (this.disposed) return;
        this.deps.onResult(ply);
      }
    } catch (e) {
      this.engine?.terminate();
      this.engine = undefined; // a new one starts with the next move
      if (!this.disposed) this.deps.onError(e as Error);
    } finally {
      this.running = false;
    }
  }

  dispose() {
    this.disposed = true;
    this.engine?.terminate();
  }
}

/** Moves that are still theory: they lead to a named opening position, directly or later in the line. */
export function bookNodes(tree: MoveTree): Set<string> {
  const book = new Set<string>();
  for (const n of Object.values(tree.nodes)) {
    if (n.id === ROOT || !openingAt(n.fen)) continue;
    for (let id: string | null = n.id; id && id !== ROOT && !book.has(id); id = tree.nodes[id].parent) book.add(id);
  }
  return book;
}

/** Judged moves by the evaluation after them, so that one new evaluation doesn't re-judge the whole tree. */
const judged = new WeakMap<
  PlyAnalysis,
  { before: PlyAnalysis; prevBefore?: PlyAnalysis; isBook: boolean; method: ReviewMethod; move: MoveReview }
>();

/** Every move of the tree whose positions before and after it have been evaluated, by node id. */
export function judgeTree(
  tree: MoveTree,
  evals: ReadonlyMap<string, PlyAnalysis>,
  method: ReviewMethod = DEFAULT_REVIEW_METHOD,
): Map<string, MoveReview> {
  const book = bookNodes(tree);
  const out = new Map<string, MoveReview>();
  for (const n of Object.values(tree.nodes)) {
    const before = n.parent ? evals.get(tree.nodes[n.parent].fen) : undefined;
    const after = evals.get(n.fen);
    if (!before || !after) continue;
    const isBook = book.has(n.id);
    // the Chess.com-style method reads the move before (Miss): only then is it worth passing
    const parent = n.parent ? tree.nodes[n.parent] : undefined;
    const grand = method === 'chesscom' && parent?.parent ? evals.get(tree.nodes[parent.parent].fen) : undefined;
    let hit = judged.get(after);
    if (
      hit?.before !== before ||
      hit.prevBefore !== grand ||
      hit.isBook !== isBook ||
      hit.method !== method ||
      hit.move.uci !== n.uci
    ) {
      const legalMoves = new Chess(before.fen).moves().length;
      const prev =
        grand && parent
          ? {
              move: { ply: parent.ply, san: parent.san, uci: parent.uci, legalMoves: 2, isBook: book.has(parent.id) },
              before: grand,
            }
          : undefined;
      const move = reviewMove({ ply: n.ply, san: n.san, uci: n.uci, legalMoves, isBook }, before, after, method, prev);
      hit = { before, prevBefore: grand, isBook, method, move };
      judged.set(after, hit);
    }
    out.set(n.id, hit.move);
  }
  return out;
}
