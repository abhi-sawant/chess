import { Chess } from 'chess.js';
import type { ChessDB } from '../db/schema';
import type { OpeningLine } from '../openings/courses';
import { exploreLines, toGameLine, type ExplorerMove, type ExplorerResult } from '../review/explorer';
import {
  fillPositions,
  gamesAt,
  indexedGames,
  INDEX_PLIES,
  readBlocks,
  type Block,
  type Blocks,
  type Hit,
} from './positionIndex';
import { keyOf, SanBoard } from './sanBoard';

/** What the position index can be asked; run in positions.worker.ts, or in place where there is no worker (tests). */
export type PositionCall =
  | { op: 'fill' }
  | {
      op: 'explore';
      fen: string;
      /** the moves that led there, when they are known: past move 15 only they can find games */
      sans?: string[];
      /** only the games you played with this colour */
      color?: 'white' | 'black';
    }
  /** the ids of the games that went through a position */
  | { op: 'games'; fen: string }
  /** where these games left the opening book */
  | { op: 'leaves'; ids: string[] }
  /** the opening book, which 'leaves' needs first. The page sends it: loaded here, the app would ship it twice */
  | { op: 'book'; book: Book };

/** The moves of every named line, and the positions (EPD) with known popular moves. */
export interface Book {
  lines: OpeningLine['sans'][];
  played: string[];
}

export interface MyExplorerResult extends ExplorerResult {
  /** games that the index doesn't have yet */
  left: number;
  /** the games found went through this position; past the index, only those with the same moves were looked for */
  anyOrder: boolean;
}

/** Where a game left the opening book in its first 15 moves; games that didn't, or whose line ended, are left out. */
export interface BookLeave {
  id: string;
  /** the half-move that left it */
  ply: number;
  /** the keys of the positions before and after it: games with both the same left the book the same way */
  from: number;
  to: number;
}

const RESULT = ['white', 'draws', 'black'] as const;

/** The games at a position and the move each went on with; undefined when the position is not a legal one. */
function hitsAt(blocks: Blocks, fen: string): { hits: Hit[]; sanOf: Map<number, string> } | undefined {
  const sanOf = new Map<number, string>();
  let at: SanBoard;
  try {
    const c = new Chess(fen);
    at = new SanBoard(c.fen());
    for (const san of c.moves()) {
      const b = at.copy();
      if (b.play(san)) sanOf.set(b.key, san);
    }
  } catch {
    return undefined;
  }
  // Two positions in four thousand million share a key. A game that goes on with a move this position doesn't have was
  // never in it.
  return { hits: gamesAt(blocks, at.key).filter((h) => !h.next || sanOf.has(h.next)), sanOf };
}

function tally(hits: Hit[], sanOf: Map<number, string>): ExplorerResult {
  const sum = { white: 0, draws: 0, black: 0 };
  const byMove = new Map<number, ExplorerMove>();
  for (const { result, next } of hits) {
    sum[RESULT[result]]++;
    if (!next) continue;
    let m = byMove.get(next);
    if (!m) byMove.set(next, (m = { uci: '', san: sanOf.get(next)!, white: 0, draws: 0, black: 0 }));
    m[RESULT[result]]++;
  }
  const n = (m: ExplorerMove) => m.white + m.draws + m.black;
  return { ...sum, moves: [...byMove.values()].sort((a, b) => n(b) - n(a)) };
}

/** Every position of the opening book, and whether the book goes on from there. */
export function bookKeys({ lines, played }: Book): Map<number, boolean> {
  interface Node {
    [san: string]: Node;
  }
  const root: Node = {};
  for (const sans of lines) sans.reduce((at, san) => (at[san] ??= {}), root);
  const out = new Map<number, boolean>();
  const walk = (node: Node, board: SanBoard) => {
    const next = Object.entries(node);
    out.set(board.key, next.length > 0 || !!out.get(board.key));
    for (const [san, child] of next) {
      const b = board.copy();
      if (b.play(san)) walk(child, b);
    }
  };
  walk(root, new SanBoard());
  for (const epd of played) out.set(keyOf(epd), true);
  return out;
}

/** The move of game `g` that left the book for good: a game that comes back by another order had not left it. */
export function leaveOf({ ids, keys }: Block, g: number, book: Map<number, boolean>): BookLeave | undefined {
  const n = ids.length;
  const at = (ply: number) => (ply ? keys[(ply - 1) * n + g] : new SanBoard().key);
  let last = 0;
  let end = 0;
  for (let ply = 1; ply <= INDEX_PLIES && at(ply); ply++) {
    end = ply;
    if (book.has(at(ply))) last = ply;
  }
  if (last === end || !(last ? book.get(at(last)) : true)) return undefined;
  return { id: ids[g], ply: last + 1, from: at(last), to: at(last + 1) };
}

/** Answers questions about one database, keeping the index in memory. */
export function createAnswers(db: ChessDB) {
  const blocks: Blocks = new Map();
  let book = new Map<number, boolean>();

  const explore = async ({ fen, sans, color }: Extract<PositionCall, { op: 'explore' }>): Promise<MyExplorerResult> => {
    await readBlocks(db, blocks);
    const left = Math.max(0, (await db.gameFacts.count()) - indexedGames(blocks));
    if (sans && sans.length > INDEX_PLIES) {
      const b = new SanBoard();
      for (const san of sans.slice(0, INDEX_PLIES)) b.play(san);
      const games = (await db.games.bulkGet(gamesAt(blocks, b.key).map((h) => h.id))).filter((g) => g !== undefined);
      const rest = games.map((g) => toGameLine({ ...g, moves: g.moves.slice(INDEX_PLIES) }));
      return { ...exploreLines(rest, sans.slice(INDEX_PLIES), color), left, anyOrder: false };
    }
    const found = hitsAt(blocks, fen);
    if (!found) return { white: 0, draws: 0, black: 0, moves: [], left, anyOrder: true };
    let { hits } = found;
    const ends = hits.filter((h) => h.last);
    if (ends.length) {
      const keyAt = new Map([...found.sanOf].map(([key, san]) => [san, key]));
      const games = await db.games.bulkGet(ends.map((h) => h.id));
      ends.forEach((h, i) => (h.next = keyAt.get(games[i]?.moves[INDEX_PLIES] ?? '') ?? 0));
    }
    if (color && hits.length) {
      const own = new Set(await db.gameFacts.where('myColor').equals(color).primaryKeys());
      hits = hits.filter((h) => own.has(h.id));
    }
    return { ...tally(hits, found.sanOf), left, anyOrder: true };
  };

  const games = async (fen: string): Promise<string[]> => {
    await readBlocks(db, blocks);
    return hitsAt(blocks, fen)?.hits.map((h) => h.id) ?? [];
  };

  const leaves = async (ids: string[]): Promise<BookLeave[]> => {
    await readBlocks(db, blocks);
    const wanted = new Set(ids);
    return [...blocks.values()].flatMap((b) =>
      b.ids.flatMap((id, g) => (wanted.has(id) ? (leaveOf(b, g, book) ?? []) : [])),
    );
  };

  return (call: PositionCall): Promise<unknown> => {
    switch (call.op) {
      case 'fill':
        return fillPositions(db, blocks);
      case 'explore':
        return explore(call);
      case 'games':
        return games(call.fen);
      case 'leaves':
        return leaves(call.ids);
      case 'book':
        book = bookKeys(call.book);
        return Promise.resolve();
    }
  };
}
