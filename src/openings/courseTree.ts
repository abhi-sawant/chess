import type { Shape } from '../db/schema';
import { addLine, addMove, fromMoves, gameNodeId, ROOT, type MoveTree } from '../review/tree';
import type { BookNode } from './courses';

/**
 * The move tree of a course page: one book line as locked moves, and what the user tried around it. Picking another
 * line (`showLine`) replaces the locked moves and keeps the user's.
 */
export interface CourseState {
  tree: MoveTree;
  nodeId: string;
  shapes: Record<string, Shape[]>;
  /** moves the page added to show a mistake, not the user's: dropped with the next line (paths, `pathsOf`) */
  demo: ReadonlySet<string>;
  /** moves of the user's that the locked line has taken over: given back when it changes (paths) */
  own: ReadonlySet<string>;
}

/** The book line as a tree of locked moves, each named where a new named line is reached. */
export function courseTree(book: BookNode, sans: string[]): MoveTree {
  const tree = fromMoves(sans);
  let at: BookNode | undefined = book;
  let last = '';
  sans.forEach((san, i) => {
    at = at?.children.find((c) => c.san === san);
    const line = at?.line;
    // a later position named after the family alone ("Sicilian Defense" again after 3.d4) says nothing new
    if (!line || line.name === last || (last && !line.variation)) return;
    last = line.name;
    const id = gameNodeId(i + 1);
    tree.nodes[id] = { ...tree.nodes[id], comment: line.variation || line.name };
  });
  return tree;
}

const nodeOf = (line: string[], ply: number) => gameNodeId(Math.min(Math.max(Math.trunc(ply), 0), line.length));

export const courseState = (book: BookNode, line: string[], ply: number): CourseState => ({
  tree: courseTree(book, line),
  nodeId: nodeOf(line, ply),
  shapes: {},
  demo: new Set(),
  own: new Set(),
});

/** Every node's moves from the start, which name it whatever its id. */
function pathsOf(tree: MoveTree): Map<string, string> {
  const out = new Map([[ROOT, '']]);
  for (const [id, path] of out)
    for (const c of tree.nodes[id].children) out.set(c, `${path && `${path} `}${tree.nodes[c].san}`);
  return out;
}

/** Plays `ucis` after `parentId` to show them, and goes to the i-th one. */
export function addDemo(s: CourseState, parentId: string, ucis: string[], i: number): CourseState {
  const r = addLine(s.tree, parentId, ucis);
  const paths = pathsOf(r.tree);
  const added = r.ids.filter((id) => !(id in s.tree.nodes)).map((id) => paths.get(id)!);
  return { ...s, tree: r.tree, nodeId: r.ids[i] ?? s.nodeId, demo: new Set([...s.demo, ...added]) };
}

/** `line` becomes the locked line; the moves and drawings the user added stay, as variations where they leave it. */
export function showLine(s: CourseState, book: BookNode, line: string[], ply: number): CourseState {
  const old = s.tree;
  const paths = pathsOf(old);
  const mine = (id: string) => {
    const path = paths.get(id)!;
    return (!old.nodes[id].game || s.own.has(path)) && !s.demo.has(path);
  };
  const keep = (id: string): boolean => mine(id) || !!s.shapes[id]?.length || old.nodes[id].children.some(keep);

  let tree = courseTree(book, line);
  const shapes: CourseState['shapes'] = {};
  const demo = new Set<string>();
  const own = new Set<string>();
  const graft = (from: string, to: string) => {
    if (s.shapes[from]?.length) shapes[to] = s.shapes[from];
    for (const id of old.nodes[from].children) {
      const { uci } = old.nodes[id];
      const there = tree.nodes[to].children.find((c) => tree.nodes[c].uci === uci);
      if (!there && !keep(id)) continue;
      const r = addMove(tree, to, uci);
      if (!r) continue;
      tree = r.tree;
      const path = paths.get(id)!;
      if (tree.nodes[r.id].game) {
        if (mine(id)) own.add(path);
      } else if (s.demo.has(path)) demo.add(path);
      graft(id, r.id);
    }
  };
  graft(ROOT, ROOT);
  return { tree, nodeId: nodeOf(line, ply), shapes, demo, own };
}
