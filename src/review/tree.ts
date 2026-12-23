import { Chess } from 'chess.js';
import { uciToMove } from './buildReview';

/**
 * Move tree for the analysis board. Game moves have ids `m<ply>` (root = `m0`) and `game: true`;
 * user/engine variations get generated ids. children[0] is the main continuation.
 */
export interface TreeNode {
  id: string;
  parent: string | null;
  ply: number;
  san: string;
  uci: string;
  fen: string;
  children: string[];
  game: boolean;
  comment?: string;
}

export interface MoveTree {
  nodes: Record<string, TreeNode>;
  seq: number;
}

export const ROOT = 'm0';
export const gameNodeId = (ply: number) => `m${ply}`;

export function fromMoves(moves: string[], startFen?: string): MoveTree {
  const c = startFen ? new Chess(startFen) : new Chess();
  // odd plies are white's moves, so a position with black to move starts at an odd ply
  const start = (c.moveNumber() - 1) * 2 + (c.turn() === 'b' ? 1 : 0);
  const nodes: Record<string, TreeNode> = {
    [ROOT]: { id: ROOT, parent: null, ply: start, san: '', uci: '', fen: c.fen(), children: [], game: true },
  };
  moves.forEach((san, i) => {
    const m = c.move(san);
    const id = gameNodeId(i + 1);
    nodes[id] = {
      id,
      parent: gameNodeId(i),
      ply: start + i + 1,
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      fen: c.fen(),
      children: [],
      game: true,
    };
    nodes[gameNodeId(i)].children.push(id);
  });
  return { nodes, seq: 0 };
}

/** Add a move (UCI) after `parentId`; reuses an existing child with the same move. Returns null if illegal. */
export function addMove(tree: MoveTree, parentId: string, uci: string): { tree: MoveTree; id: string } | null {
  const parent = tree.nodes[parentId];
  if (!parent) return null;
  const existing = parent.children.find((k) => tree.nodes[k].uci === uci);
  if (existing) return { tree, id: existing };
  let san: string;
  let fen: string;
  let norm: string;
  try {
    const c = new Chess(parent.fen);
    const m = c.move(uciToMove(uci));
    san = m.san;
    fen = c.fen();
    norm = m.from + m.to + (m.promotion ?? '');
  } catch {
    return null;
  }
  const again = parent.children.find((k) => tree.nodes[k].uci === norm);
  if (again) return { tree, id: again };
  const id = `v${tree.seq + 1}`;
  const node: TreeNode = { id, parent: parentId, ply: parent.ply + 1, san, uci: norm, fen, children: [], game: false };
  return {
    tree: {
      seq: tree.seq + 1,
      nodes: { ...tree.nodes, [parentId]: { ...parent, children: [...parent.children, id] }, [id]: node },
    },
    id,
  };
}

/** Add a whole line; returns the ids of each move added (stops at the first illegal move). */
export function addLine(tree: MoveTree, parentId: string, ucis: string[]): { tree: MoveTree; ids: string[] } {
  const ids: string[] = [];
  let t = tree;
  let at = parentId;
  for (const u of ucis) {
    const r = addMove(t, at, u);
    if (!r) break;
    t = r.tree;
    at = r.id;
    ids.push(r.id);
  }
  return { tree: t, ids };
}

/**
 * How much of an engine line the tree already holds. `ids` are the nodes of its moves, as far as they go. `whole` means
 * the tree holds nothing but (a start of) the line there: no comment and no other branch, so drawing the line shows it all.
 */
export function lineInTree(tree: MoveTree, parentId: string, ucis: string[]): { ids: string[]; whole: boolean } {
  const ids: string[] = [];
  let at = tree.nodes[parentId];
  for (const u of ucis) {
    const next = at?.children.find((c) => tree.nodes[c].uci === u);
    if (!next) break;
    ids.push(next);
    at = tree.nodes[next];
  }
  const whole = ids.every((id, i) => {
    const n = tree.nodes[id];
    return !n.game && !n.comment && n.children.length === (i < ids.length - 1 ? 1 : 0);
  });
  return { ids, whole };
}

/** Ids from the root to `id`, inclusive. */
export function pathTo(tree: MoveTree, id: string): string[] {
  const out: string[] = [];
  let cur: TreeNode | undefined = tree.nodes[id];
  while (cur) {
    out.push(cur.id);
    cur = cur.parent ? tree.nodes[cur.parent] : undefined;
  }
  return out.reverse();
}

export const nextId = (tree: MoveTree, id: string) => tree.nodes[id]?.children[0];
export const prevId = (tree: MoveTree, id: string) => tree.nodes[id]?.parent ?? undefined;

/** Last node of the main continuation from `id`. */
export function lineEnd(tree: MoveTree, id: string): string {
  let cur = id;
  while (tree.nodes[cur]?.children[0]) cur = tree.nodes[cur].children[0];
  return cur;
}

export const STEP_KEYS: ReadonlySet<string> = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
]);

/** Where a stepping key leads from `id`: along the line, or (up and down) between the moves tried in one position. */
export function stepTo(tree: MoveTree, id: string, key: string): string | undefined {
  const node = tree.nodes[id];
  if (!node) return undefined;
  const siblings = node.parent ? tree.nodes[node.parent].children : [ROOT];
  const sibling = (d: number) => siblings[(siblings.indexOf(id) + d + siblings.length) % siblings.length];
  switch (key) {
    case 'ArrowRight':
      return node.children[0];
    case 'ArrowLeft':
      return node.parent ?? undefined;
    case 'Home':
      return ROOT;
    case 'End':
      return lineEnd(tree, id);
    case 'ArrowUp':
      return siblings.length > 1 ? sibling(-1) : ROOT;
    case 'ArrowDown':
      return siblings.length > 1 ? sibling(1) : lineEnd(tree, id);
    default:
      return undefined;
  }
}

/** Nearest game-move ancestor (or self): the mainline ply this node hangs off. */
export function mainlinePly(tree: MoveTree, id: string): number {
  let cur: TreeNode | undefined = tree.nodes[id];
  while (cur && !cur.game) cur = cur.parent ? tree.nodes[cur.parent] : undefined;
  return cur?.ply ?? 0;
}

/** Delete a variation node and everything after it. Game moves can't be deleted. */
export function removeNode(tree: MoveTree, id: string): MoveTree {
  const n = tree.nodes[id];
  if (!n || n.game || !n.parent) return tree;
  const nodes = { ...tree.nodes };
  const stack = [id];
  while (stack.length) {
    const k = stack.pop()!;
    stack.push(...(nodes[k]?.children ?? []));
    delete nodes[k];
  }
  const p = nodes[n.parent];
  nodes[n.parent] = { ...p, children: p.children.filter((c) => c !== id) };
  return { ...tree, nodes };
}

/** Move a variation up to be the first alternative among its siblings (the game move always stays first). */
export function promote(tree: MoveTree, id: string): MoveTree {
  const n = tree.nodes[id];
  if (!n || n.game || !n.parent) return tree;
  const p = tree.nodes[n.parent];
  const rest = p.children.filter((c) => c !== id);
  const gameFirst = rest.length && tree.nodes[rest[0]].game;
  const children = gameFirst ? [rest[0], id, ...rest.slice(1)] : [id, ...rest];
  return { ...tree, nodes: { ...tree.nodes, [p.id]: { ...p, children } } };
}

/**
 * What "promote" moves from anywhere in a variation: the move that starts it. Undefined when it already comes first (after
 * the game's own move), so promoting would change nothing.
 */
export function promoteTarget(tree: MoveTree, id: string): string | undefined {
  let n = tree.nodes[id];
  while (n?.parent && tree.nodes[n.parent].children[0] === n.id) n = tree.nodes[n.parent];
  if (!n?.parent || n.game) return undefined;
  const { children } = tree.nodes[n.parent];
  return children.indexOf(n.id) > (tree.nodes[children[0]].game ? 1 : 0) ? n.id : undefined;
}

export function setComment(tree: MoveTree, id: string, comment: string): MoveTree {
  const n = tree.nodes[id];
  if (!n) return tree;
  return { ...tree, nodes: { ...tree.nodes, [id]: { ...n, comment: comment || undefined } } };
}

/** True when a stored tree has the same game moves as a freshly built one. */
export function sameGame(stored: MoveTree, fresh: MoveTree): boolean {
  const ids = Object.keys(fresh.nodes);
  if (ids.some((k) => stored.nodes[k]?.uci !== fresh.nodes[k].uci || !stored.nodes[k].game)) return false;
  return Object.values(stored.nodes).filter((n) => n.game).length === ids.length;
}
