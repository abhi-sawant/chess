import { Chess } from 'chess.js';
import { familyOf } from './family';
import { lineMistakes, sharesAt, type OpeningData } from './pitfalls';

/**
 * The opening trainer's courses: one per opening family, built from every named line of the CC0 lichess-org
 * chess-openings dataset (`lines.json`, written by `npm run openings`). A course's lines form a move tree (`BookNode`);
 * its main line starts with the opening's own moves (`root`), then follows, at each position, the move club players choose most (`opening-data.json`, `npm run
 * opening-data`), or the one with the most named lines behind it where there are too few games.
 */

export type LineRow = [eco: string, name: string, sans: string];

export interface OpeningLine {
  eco: string;
  /** full name, e.g. "Sicilian Defense: Najdorf Variation" */
  name: string;
  family: string;
  /** the name without the family, '' for the family's own line */
  variation: string;
  sans: string[];
  /** a named trap (the dataset names a few lines "Trap" or "Mate") */
  trap: boolean;
}

export interface CourseInfo {
  family: string;
  slug: string;
  /** ECO codes of its lines, first and last */
  eco: [string, string];
  /** the side that chooses this opening (`sideOf`) */
  side: 'white' | 'black';
  /** the opening's own moves, e.g. ['e4', 'c5']: the shortest line named just after the family, or its `ROOTS` entry */
  root: string[];
  lines: OpeningLine[];
  traps: OpeningLine[];
}

export interface BookNode {
  san: string;
  /** the move as UCI, filled when the course tree is built */
  uci: string;
  /** EPD (FEN without the move counters) after the move */
  epd: string;
  /** the named line ending here, if any */
  line?: OpeningLine;
  children: BookNode[];
  /** named lines ending here or below */
  size: number;
}

const TRAP = /\btrap\b|\bmate\b|shilling/i;

export function slugify(family: string): string {
  return family
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Openings whose shortest line is a poor place to start: a rare move order, a side line, or an end with nothing after
 * it. Each entry is a position of the course's book that its usual lines go through.
 */
const ROOTS: Record<string, string> = {
  // only a side line (…c5 and …Qa5+) is named after it: stop at White's Colle set-up
  'Colle System': 'd4 g6 Nf3 Bg7 e3 c5 Bd3',
  'Pterodactyl Defense': 'e4 g6 d4 Bg7 Nc3 c5',
  'Old Indian Defense': 'd4 Nf6 c4 d6',
  'Rat Defense': 'e4 d6 d4',
  'Neo-Grünfeld Defense': 'd4 Nf6 c4 g6 g3 d5',
  'English Defense': 'd4 e6 c4 b6',
  // every way to decline is a variation of its own: none of them is the opening's
  'Blackmar-Diemer Gambit Declined': 'd4 d5 e4 dxe4 Nc3 Nf6 f3',
  'Benko Gambit Declined': 'd4 Nf6 c4 c5 d5 b5',
};

export const epdOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/**
 * The course a family belongs to. The dataset names a few families after a setup ("London System, with Bd3"); those
 * join the plain one, which also keeps a game's family (`familyOf`) matching its course.
 */
export const courseFamily = (family: string) => family.replace(/, with .*$/, '');

export function toLine([eco, name, sans]: LineRow): OpeningLine {
  const own = familyOf(name);
  const family = courseFamily(own);
  const i = name.indexOf(':');
  const rest = i === -1 ? '' : name.slice(i + 1).trim();
  const setup = own.slice(family.length).replace(/^,\s*/, '');
  return {
    eco,
    name,
    family,
    variation: [setup, rest].filter(Boolean).join(', '),
    sans: sans ? sans.split(' ') : [],
    trap: TRAP.test(name),
  };
}

/** Group lines into courses, the families with the most named lines first. */
export function buildCourses(rows: readonly LineRow[]): CourseInfo[] {
  const byFamily = new Map<string, OpeningLine[]>();
  for (const row of rows) {
    const line = toLine(row);
    const list = byFamily.get(line.family);
    if (list) list.push(line);
    else byFamily.set(line.family, [line]);
  }
  const courses: CourseInfo[] = [];
  for (const [family, lines] of byFamily) {
    const plain = lines.filter((l) => !l.variation);
    const root =
      (ROOTS[family] as string | undefined)?.split(' ') ??
      (plain.length ? plain : lines).reduce((a, b) => (b.sans.length < a.sans.length ? b : a)).sans;
    const ecos = lines.map((l) => l.eco).sort();
    courses.push({
      family,
      slug: slugify(family),
      eco: [ecos[0], ecos[ecos.length - 1]],
      side: sideOf(family, root),
      root,
      lines,
      traps: lines.filter((l) => l.trap),
    });
  }
  return courses.sort((a, b) => b.lines.length - a.lines.length || a.family.localeCompare(b.family));
}

/**
 * Who chooses the opening. The name says it for most ("Defense", "Declined", "Countergambit": Black; "Opening", "Game",
 * "Attack", "System": White); the dataset sometimes names a line a move later (the King's Indian from 3.Nc3), so the
 * last mover of the shortest line only decides the rest (gambits).
 */
export function sideOf(family: string, root: readonly string[]): 'white' | 'black' {
  if (/defen[cs]e|declined|accepted|countergambit|counterattack/i.test(family)) return 'black';
  if (/opening|\bgame\b|attack|system/i.test(family)) return 'white';
  return root.length % 2 === 1 ? 'white' : 'black';
}

/** Traps whose moves end on the mistake (a move the pitfall data doesn't list), by the side that profits from it. */
const TRAP_SIDE: Record<string, 'white' | 'black'> = {
  'Ruy Lopez: Berlin Defense, Tarrasch Trap': 'white',
  "Kádas Opening: Beginner's Trap": 'black',
  'Ware Opening: Meadow Hay Trap': 'black',
};

/** The side that springs a named trap: not the one that makes the line's last known mistake, else the last to move. */
export function trapSide(line: Pick<OpeningLine, 'name' | 'sans'>, data: OpeningData): 'white' | 'black' {
  const known = TRAP_SIDE[line.name] as 'white' | 'black' | undefined;
  if (known) return known;
  const last = lineMistakes(data, line.sans).at(-1);
  const whiteMoved = (ply: number) => ply % 2 === 0;
  if (last) return whiteMoved(last.ply) ? 'black' : 'white';
  return whiteMoved(line.sans.length - 1) ? 'white' : 'black';
}

let loaded: Promise<CourseInfo[]> | undefined;

/** The names of all courses, those with the most lines first. Loads the lines only, not the move data. */
let names: Promise<string[]> | undefined;
export function courseNames(): Promise<string[]> {
  names ??= import('./lines.json')
    .then(({ default: rows }) => {
      const lines = new Map<string, number>();
      for (const [, name] of rows as unknown as LineRow[]) {
        const family = courseFamily(familyOf(name));
        lines.set(family, (lines.get(family) ?? 0) + 1);
      }
      return [...lines].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([family]) => family);
    })
    .catch((e: unknown) => {
      names = undefined;
      throw e;
    });
  return names;
}

let data: OpeningData = { played: {}, pitfalls: {} };
/** Move popularity and common mistakes; filled once `loadCourses` resolves. */
export const openingData = () => data;

/**
 * All courses; the line and move data are separate chunks, loaded on first use. A failed load is forgotten, so the next
 * call tries again.
 */
export function loadCourses(): Promise<CourseInfo[]> {
  loaded ??= Promise.all([import('./lines.json'), import('./opening-data.json')])
    .then(([lines, moves]) => {
      data = moves.default as unknown as OpeningData;
      return buildCourses(lines.default as unknown as LineRow[]);
    })
    .catch((e: unknown) => {
      loaded = undefined;
      throw e;
    });
  return loaded;
}

/** The order moves are offered in: a common mistake last, then by popularity, then by named lines behind them. */
function bookOrder(played: OpeningData | undefined, epd: string) {
  const shares = played && sharesAt(played, epd);
  const bad = new Set(played?.pitfalls[epd]?.map((r) => r[0]));
  return (a: { san: string; size: number }, b: { san: string; size: number }) =>
    Number(bad.has(a.san)) - Number(bad.has(b.san)) ||
    (shares?.get(b.san) ?? 0) - (shares?.get(a.san) ?? 0) ||
    b.size - a.size;
}

/**
 * A course's lines as a move tree from the starting position. The tree is built first and then walked once with
 * chess.js, so moves shared by many lines are played only once. With `played`, continuations are ordered by popularity
 * (a common mistake after the sound moves), then by named lines.
 */
export function buildBook(course: Pick<CourseInfo, 'lines'>, played?: OpeningData): BookNode {
  const chess = new Chess();
  const root: BookNode = { san: '', uci: '', epd: epdOf(chess.fen()), children: [], size: 0 };
  for (const line of course.lines) {
    let at = root;
    for (const san of line.sans) {
      let next = at.children.find((c) => c.san === san);
      if (!next) at.children.push((next = { san, uci: '', epd: '', children: [], size: 0 }));
      at = next;
    }
    at.line = line;
  }
  const fill = (n: BookNode): number => {
    n.size = n.line ? 1 : 0;
    for (const c of n.children) {
      const m = chess.move(c.san);
      c.uci = m.from + m.to + (m.promotion ?? '');
      c.epd = epdOf(chess.fen());
      n.size += fill(c);
      chess.undo();
    }
    if (n.children.length > 1) n.children.sort(bookOrder(played, n.epd));
    return n.size;
  };
  fill(root);
  return root;
}

const books = new WeakMap<CourseInfo, BookNode>();

export const hasBook = (course: CourseInfo) => books.has(course);

/** `buildBook`, built once per course. */
export function bookOf(course: CourseInfo): BookNode {
  let b = books.get(course);
  if (!b) books.set(course, (b = buildBook(course, data)));
  return b;
}

/**
 * The line a course opens on. `m` from an address (SAN joined by `_`), if it is a legal move order, extended along the
 * main line; otherwise the course's default line, which goes through the opening's own position (`root`): following the
 * most popular move from move 1 would lead into a transposition from another opening. Another move order goes on from
 * the position it reaches. With `learner`, the line stops before a move that side is told not to play.
 */
export function bookLine(
  book: BookNode,
  m: string,
  root: readonly string[],
  learner?: { side: 'white' | 'black'; data: OpeningData },
): string[] {
  const stop = learner && ((at: BookNode, ply: number) => ownMistake(learner.data, learner.side, at, ply));
  const prefix = m ? m.split('_') : [];
  const c = new Chess();
  try {
    for (const san of prefix) c.move(san);
  } catch {
    return mainLine(book, root, stop);
  }
  if (prefix.every((san, i) => root[i] === san)) return mainLine(book, root, stop);
  if (nodeAt(book, prefix)) return mainLine(book, prefix, stop);
  const other = bookPositions(book).get(epdOf(c.fen()));
  if (!other) return prefix;
  // positions in a book can't repeat along a line, so this ends
  return [...prefix, ...mainLine(book, other, stop).slice(other.length)];
}

/** The moves of an address exactly as they are; undefined if there are none or they can't be played. */
export function exactLine(m: string): string[] | undefined {
  if (!m) return undefined;
  const sans = m.split('_');
  const c = new Chess();
  try {
    for (const san of sans) c.move(san);
  } catch {
    return undefined;
  }
  return sans;
}

/** The book's next move at `at` (after `ply` moves) is the learner's and a common mistake. */
const ownMistake = (data: OpeningData, side: 'white' | 'black', at: BookNode, ply: number) =>
  (ply % 2 === 0) === (side === 'white') && !!data.pitfalls[at.epd]?.some((r) => r[0] === at.children[0].san);

/** The node reached by `sans` from the root, if the book holds that move order. */
export function nodeAt(book: BookNode, sans: readonly string[]): BookNode | undefined {
  let at: BookNode | undefined = book;
  for (const san of sans) {
    at = at.children.find((c) => c.san === san);
    if (!at) return undefined;
  }
  return at;
}

/** Every book position by EPD, with the first move order that reaches it (so transpositions find the book too). */
export function bookPositions(book: BookNode): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (n: BookNode, path: string[]) => {
    if (!out.has(n.epd)) out.set(n.epd, path);
    for (const c of n.children) walk(c, [...path, c.san]);
  };
  walk(book, []);
  return out;
}

/** Where a position stands in the book: once for each move order the book reaches it by. */
export interface BookPlace {
  node: BookNode;
  path: string[];
}

export function bookPlaces(book: BookNode): Map<string, BookPlace[]> {
  const out = new Map<string, BookPlace[]>();
  const walk = (node: BookNode, path: string[]) => {
    const list = out.get(node.epd);
    if (list) list.push({ node, path });
    else out.set(node.epd, [{ node, path }]);
    for (const c of node.children) walk(c, [...path, c.san]);
  };
  walk(book, []);
  return out;
}

/** The places of a position with the user's own move order (`sans`) first, if the book has it. */
export function ownFirst(places: readonly BookPlace[], sans: readonly string[]): BookPlace[] {
  const own = (p: BookPlace) => p.path.length === sans.length && p.path.every((s, i) => s === sans[i]);
  return [...places].sort((a, b) => Number(own(b)) - Number(own(a)));
}

export interface BookMove {
  san: string;
  uci: string;
  /** named lines that go on with it */
  size: number;
  /** the line it leads to */
  ahead?: OpeningLine;
  trap: boolean;
}

/** The book's continuations at a position, from every move order that reaches it. */
export function bookMoves(places: readonly BookPlace[], played?: OpeningData): BookMove[] {
  const out = new Map<string, BookMove>();
  for (const { node } of places)
    for (const c of node.children) {
      const m = out.get(c.uci);
      if (!m) out.set(c.uci, { san: c.san, uci: c.uci, size: c.size, ahead: nameAhead(c), trap: hasTrap(c) });
      else {
        m.size += c.size;
        m.ahead ??= nameAhead(c);
        m.trap ||= hasTrap(c);
      }
    }
  return [...out.values()].sort(bookOrder(played, places[0]?.node.epd ?? ''));
}

/**
 * `prefix`, then the first continuation (`buildBook`'s order) at each position, to the end of the book or where `stop`
 * says so (asked with the position and the number of moves before it).
 */
export function mainLine(
  book: BookNode,
  prefix: readonly string[] = [],
  stop?: (at: BookNode, ply: number) => boolean,
): string[] {
  const out = [...prefix];
  let at = nodeAt(book, prefix);
  while (at?.children.length && !stop?.(at, out.length)) {
    at = at.children[0];
    out.push(at.san);
  }
  return out;
}

/** The name a move leads to: its own line's, or the first named line further along its main line. */
export function nameAhead(node: BookNode): OpeningLine | undefined {
  for (let n: BookNode | undefined = node; n; n = n.children[0]) if (n.line) return n.line;
  return undefined;
}

/** The deepest named line on the way from the root along `sans` (in this book). */
export function namedAt(book: BookNode, sans: readonly string[]): OpeningLine | undefined {
  let at: BookNode | undefined = book;
  let best = book.line;
  for (const san of sans) {
    at = at.children.find((c) => c.san === san);
    if (!at) break;
    if (at.line) best = at.line;
  }
  return best;
}

/** Contains a named trap at or below this node. */
export function hasTrap(node: BookNode): boolean {
  return !!node.line?.trap || node.children.some(hasTrap);
}

/**
 * Where an opening of the user's games is studied: its course, by the opening's or the family's name. With `sans` (the
 * moves of a game up to the named position) it opens there instead of on the course's default line. `as`: the side the
 * user has it from, which the board is shown from.
 */
export function courseHref(name: string, sans?: readonly string[], as?: 'white' | 'black'): string {
  const params = [
    ...(sans?.length ? [`m=${encodeURIComponent(sans.join('_'))}`, `ply=${sans.length}`] : []),
    ...(as ? [`as=${as}`] : []),
  ];
  return `/openings/learn/${slugify(courseFamily(familyOf(name)))}${params.length ? `?${params.join('&')}` : ''}`;
}

/** The opening tag the lichess puzzle database uses for a family ("Queen's Gambit" -> "Queens_Gambit"). */
export const puzzleTag = (family: string) =>
  family
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’.,]/g, '')
    .replace(/\s+/g, '_');

/** Openings that some puzzles are tagged with under another name. */
const PUZZLE_ALIASES: Record<string, readonly string[]> = {
  'Englund Gambit': ['Englund_Gambit_Complex'],
  'Englund Gambit Declined': ['Englund_Gambit_Complex_Declined'],
  Formation: ['System'],
  'Italian Game': ['Giuoco_Piano'],
  "King's Pawn Game": ['Kings_Pawn'],
  'Owen Defense': ['Guatemala_Defense'],
  "Petrov's Defense": ['Russian_Game'],
};

/** The puzzle database's tags for a course, of those it has (`known`): the family, its set-ups and its other names. */
export function puzzleTags(course: Pick<CourseInfo, 'family' | 'lines'>, known: readonly string[]): string[] {
  const names = [course.family, ...course.lines.map((l) => familyOf(l.name))];
  const aliases = (PUZZLE_ALIASES as Record<string, readonly string[] | undefined>)[course.family] ?? [];
  return [...new Set([...names.map(puzzleTag), ...aliases])].filter((t) => known.includes(t));
}

/** "1.e4 c5 2.Nf3" */
export function formatSans(sans: readonly string[], startPly = 0): string {
  return sans
    .map((s, i) => {
      const ply = startPly + i;
      if (ply % 2 === 0) return `${ply / 2 + 1}.${s}`;
      return i === 0 ? `${Math.floor(ply / 2) + 1}…${s}` : s;
    })
    .join(' ');
}
