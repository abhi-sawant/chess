import { Chess, DEFAULT_POSITION } from 'chess.js';
import type { Shape } from '../db/schema';
import { hasNotes, type Notes } from './annotations';
import { checkSetup, setupFromFen } from './setup';
import { fromMoves, ROOT, type MoveTree, type TreeNode } from './tree';

/**
 * Reads a PGN into a move tree with its variations, comments and drawings (`[%cal]`, `[%csl]`): for the analysis
 * board's paste box, and for the notes a game's own PGN came with. The other half of `pgnExport.ts`. Move glyphs (`!`,
 * `$2`), evals and engine verdicts ("Mistake. Nf3 was best.") are left out: the app judges the moves itself.
 */

export interface ReadPgn extends Notes {
  tags: Record<string, string>;
  /** moves of the main line */
  moves: number;
  /** variations that end early, at a move that isn't possible */
  cut: number;
}

/** A tree this big would freeze the move list (an opening book, not a game). */
const MAX_MOVES = 5000;

const TAG = /\s*\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/y;
const TOKEN =
  /\{([^}]*)\}?|;(.*)|^%.*|([()])|\$\d+|(?:1-0|0-1|1\/2-1\/2|½-½|\*)(?=[\s(){;]|$)|\d+\s*(?:\.+|…)\s*…?|[^\s{}();$]+/gm;
const RESULT = /^(?:1-0|0-1|1\/2-1\/2|\*)$/;
const NULL_MOVE = /^(?:--|Z0|null|@@@@)$/i;
/** results, evaluation signs, and ChessBase's marks for a novelty, a diagram and en passant: nothing to play */
const NO_MOVE = /^(?:1-0|0-1|1\/2-1\/2|½-½|\d+|[^\p{L}\d]+|N|D|e\.?p\.?)$/u;
/** what lichess and this app's own export write about a move */
const VERDICT =
  /^(?:\([-+#\d.]+ → [-+#\d.]+\) ?)?(?:Inaccuracy|Mistake|Blunder|Miss)\.(?: \S+ was best\.|$)\s*|^Engine line$/;

const BRUSH: Record<string, Shape['brush']> = { G: 'green', R: 'red', B: 'blue', Y: 'yellow' };

function readTags(pgn: string): { tags: Record<string, string>; body: string } {
  const text = pgn.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const tags: Record<string, string> = {};
  let end = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    tags[m[1]] = m[2].replace(/\\(.)/g, '$1');
    end = TAG.lastIndex;
  }
  return { tags, body: text.slice(end) };
}

/** A comment in braces: the words in it, and the drawings. */
function readComment(raw: string): { text: string; shapes: Shape[] } {
  const shapes: Shape[] = [];
  const text = raw.replace(/\[%(\w+)\s*([^\]]*)\]/g, (_, command: string, args: string) => {
    if (command === 'cal' || command === 'csl')
      for (const item of args.split(',')) {
        const m = /^\s*([GRBY])([a-h][1-8])([a-h][1-8])?\s*$/.exec(item);
        if (m && !!m[3] === (command === 'cal')) shapes.push({ from: m[2], to: m[3], brush: BRUSH[m[1]] });
      }
    return ' ';
  });
  return { text: text.replace(/\s+/g, ' ').trim().replace(VERDICT, ''), shapes };
}

/** The position the moves start from. Checked, because Stockfish can crash on impossible ones. */
function startOf(tags: Record<string, string>): string {
  const tag = (name: string) => Object.entries(tags).find(([k]) => k.toLowerCase() === name)?.[1] ?? '';
  const variant = tag('variant').toLowerCase();
  if (variant && !['standard', 'chess', 'from position'].includes(variant))
    throw new Error(`This is a game of ${tag('variant')}. Only standard chess works here.`);
  if (!tag('fen')) return DEFAULT_POSITION;
  const s = setupFromFen(tag('fen'));
  if (!s) throw new Error('The start position in this PGN isn’t a valid FEN.');
  const checked = checkSetup(s);
  if (!checked.fen) throw new Error(`The start position can’t be used. ${checked.error}`);
  return checked.fen;
}

/**
 * The first game of `pgn`. With `game` (the tree of a stored game) the main line has to be that game's: its moves stay
 * the locked `game` nodes. Throws a readable error when the main line can't be played.
 */
export function readPgn(pgn: string, game?: MoveTree): ReadPgn {
  const { tags, body } = readTags(pgn);
  const base = game ?? fromMoves([], startOf(tags));
  const nodes: Record<string, TreeNode> = {};
  for (const n of Object.values(base.nodes)) nodes[n.id] = { ...n, children: [...n.children] };
  let { seq } = base;
  const shapes: Record<string, Shape[]> = {};
  const note = (id: string, c: { text: string; shapes: Shape[] }) => {
    if (c.text) nodes[id].comment = nodes[id].comment ? `${nodes[id].comment} ${c.text}` : c.text;
    if (c.shapes.length) shapes[id] = [...(shapes[id] ?? []), ...c.shapes];
  };

  /** a line being read; `dead` after a move that isn't possible, `early` holds the comments before its first move */
  interface Line {
    chess: Chess;
    at: string;
    moved: boolean;
    dead: boolean;
    early: { text: string; shapes: Shape[] }[];
  }
  const main: Line = { chess: new Chess(nodes[ROOT].fen), at: ROOT, moved: false, dead: false, early: [] };
  const open: Line[] = [];
  let line = main;
  let moves = 0;
  let cut = 0;
  let ended = false;

  const play = (token: string): boolean => {
    const san = token.replace(/[!?]+$/, '').replace(/^[0Oo]-[0Oo](-[0Oo])?/, (_, long) => (long ? 'O-O-O' : 'O-O'));
    if (NULL_MOVE.test(san)) return false;
    let m: ReturnType<Chess['move']>;
    try {
      m = line.chess.move(san);
    } catch {
      return false;
    }
    const uci = m.from + m.to + (m.promotion ?? '');
    const parent = nodes[line.at];
    let id = parent.children.find((k) => nodes[k].uci === uci);
    if (game && line === main && !(id && nodes[id].game)) throw new Error('The PGN is of another game.');
    if (!id) {
      if (seq >= MAX_MOVES) throw new Error(`This PGN is too big: more than ${MAX_MOVES.toLocaleString()} moves.`);
      id = `v${++seq}`;
      const node = { id, parent: parent.id, ply: parent.ply + 1, san: m.san, uci, fen: line.chess.fen() };
      nodes[id] = { ...node, children: [], game: false };
      parent.children.push(id);
    }
    // a variation that repeats the move may already have gone on from here: the main line comes first
    if (line === main && parent.children[0] !== id) parent.children.sort((a, b) => +(b === id) - +(a === id));
    line.at = id;
    line.moved = true;
    for (const c of line.early.splice(0)) note(id, c);
    return true;
  };

  for (const m of body.matchAll(TOKEN)) {
    const [token, braces, rest, bracket] = m;
    if (braces !== undefined || rest !== undefined) {
      if (line.dead) continue;
      const c = readComment(braces ?? rest);
      if (line === main || line.moved) note(line.at, c);
      else line.early.push(c);
    } else if (ended) {
      break; // only a comment can follow the result: this is the next game
    } else if (bracket === '(') {
      open.push(line);
      // a variation replaces the move just played
      const from = nodes[line.at].parent;
      const dead = line.dead || !from;
      const at = from ?? line.at;
      line = { chess: dead ? line.chess : new Chess(nodes[at].fen), at, moved: false, dead, early: [] };
    } else if (bracket === ')') {
      line = open.pop() ?? main;
    } else if (line === main && RESULT.test(token)) {
      tags.Result ??= token;
      ended = true;
    } else if (!line.dead && !/^[%$]|^\d+\s*[.…]/.test(token) && !NO_MOVE.test(token)) {
      if (play(token)) {
        if (line === main) moves++;
      } else if (line === main) {
        if (!moves) throw new Error('This isn’t a FEN or a PGN.');
        const next = nodes[line.at].ply + 1;
        throw new Error(`Move ${Math.ceil(next / 2)}${next % 2 ? '.' : '...'} ${token} isn’t possible.`);
      } else {
        line.dead = true;
        cut++;
      }
    }
  }
  return { tree: { nodes, seq }, shapes, tags, moves, cut };
}

/** What was pasted into the analysis board: a FEN, or the first game of a PGN. Throws a readable error. */
export function readPaste(text: string): Partial<Pick<ReadPgn, 'tags'>> & Omit<ReadPgn, 'tags'> {
  const t = text.trim();
  const s = setupFromFen(t);
  if (s) {
    const checked = checkSetup(s);
    if (!checked.fen) throw new Error(checked.error);
    return { tree: fromMoves([], checked.fen), shapes: {}, moves: 0, cut: 0 };
  }
  const read = readPgn(firstGame(t));
  if (!read.moves && read.tree.nodes[ROOT].fen === DEFAULT_POSITION) throw new Error('There are no moves in this PGN.');
  return read;
}

/** Up to the tags of the next game. */
function firstGame(text: string): string {
  const start = /^(?:\s*\[\s*\w+\s+"(?:[^"\\]|\\.)*"\s*\])*/.exec(text)![0].length;
  // not \s* twice in a row: that takes for ever on a text with many empty lines
  const next = /\n[^\S\n]*\n\s*\[\s*\w+\s+"/.exec(text.slice(start));
  return next ? text.slice(0, start + next.index) : text;
}

/**
 * The comments, variations and drawings in a stored game's own PGN; null without any. Most PGNs only have clock times,
 * which is seen without playing the game.
 */
export function pgnNotes(pgn: string, game: MoveTree): Notes | null {
  const { body } = readTags(pgn);
  let written = false;
  const moves = body.replace(/\{([^}]*)\}/g, (_, c: string) => {
    written ||= !!c.replace(/\[%(?!cal|csl)\w+[^\]]*\]/g, '').trim();
    return ' ';
  });
  if (!written && !/[(;]/.test(moves)) return null;
  try {
    const { tree, shapes } = readPgn(pgn, game);
    return hasNotes({ tree, shapes }) ? { tree, shapes } : null;
  } catch {
    return null; // the game itself was read another way: it opens without them
  }
}
