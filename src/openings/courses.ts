import { Chess } from 'chess.js';
import { familyOf } from './detectOpening';
import { sharesAt, type OpeningData } from './pitfalls';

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

let loaded: Promise<CourseInfo[]> | undefined;

let data: OpeningData = { played: {}, pitfalls: {} };
/** Move popularity and common mistakes; filled once `loadCourses` resolves. */
export const openingData = () => data;

/** All courses; the line and move data are separate chunks, loaded on first use. */
export function loadCourses(): Promise<CourseInfo[]> {
  loaded ??= Promise.all([import('./lines.json'), import('./opening-data.json')]).then(([lines, moves]) => {
    data = moves.default as unknown as OpeningData;
    return buildCourses(lines.default as unknown as LineRow[]);
  });
  return loaded;
}

/**
 * A course's lines as a move tree from the starting position. Lines are replayed once here (chess.js). With `played`,
 * continuations are ordered by popularity (a common mistake after the sound moves), then by named lines.
 */
export function buildBook(course: Pick<CourseInfo, 'lines'>, played?: OpeningData): BookNode {
  const chess = new Chess();
  const root: BookNode = { san: '', uci: '', epd: epdOf(chess.fen()), children: [], size: 0 };
  for (const line of course.lines) {
    chess.reset();
    let at = root;
    for (const san of line.sans) {
      let next = at.children.find((c) => c.san === san);
      if (!next) {
        const m = chess.move(san);
        next = { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), epd: epdOf(chess.fen()), children: [], size: 0 };
        at.children.push(next);
      } else chess.move(san);
      at = next;
    }
    at.line = line;
  }
  const count = (n: BookNode): number => {
    n.size = (n.line ? 1 : 0) + n.children.reduce((s, c) => s + count(c), 0);
    const shares = played && n.children.length > 1 ? sharesAt(played, n.epd) : undefined;
    const bad = new Set(played?.pitfalls[n.epd]?.map((r) => r[0]));
    n.children.sort(
      (a, b) =>
        Number(bad.has(a.san)) - Number(bad.has(b.san)) ||
        (shares?.get(b.san) ?? 0) - (shares?.get(a.san) ?? 0) ||
        b.size - a.size,
    );
    return n.size;
  };
  count(root);
  return root;
}

const books = new WeakMap<CourseInfo, BookNode>();

/** `buildBook`, built once per course. */
export function bookOf(course: CourseInfo): BookNode {
  let b = books.get(course);
  if (!b) books.set(course, (b = buildBook(course, data)));
  return b;
}

/**
 * The line a course opens on. `m` from an address (SAN joined by `_`), if it is a legal move order, extended along the
 * main line; otherwise the course's default line, which goes through the opening's own position (`root`): following the
 * most popular move from move 1 would lead into a transposition from another opening.
 */
export function bookLine(book: BookNode, m: string, root: readonly string[]): string[] {
  const prefix = m ? m.split('_') : [];
  try {
    const c = new Chess();
    for (const san of prefix) c.move(san);
  } catch {
    return mainLine(book, root);
  }
  return mainLine(book, prefix.every((san, i) => root[i] === san) ? root : prefix);
}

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

/** `prefix`, then the first continuation (`buildBook`'s order) at each position, to the end of the book. */
export function mainLine(book: BookNode, prefix: readonly string[] = []): string[] {
  const at = nodeAt(book, prefix);
  if (!at) return [...prefix];
  const out = [...prefix];
  for (let n = at.children[0]; n; n = n.children[0]) out.push(n.san);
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
 * moves of a game up to the named position) it opens there instead of on the course's default line.
 */
export function courseHref(name: string, sans?: readonly string[]): string {
  const to = `/openings/learn/${slugify(courseFamily(familyOf(name)))}`;
  return sans?.length ? `${to}?m=${encodeURIComponent(sans.join('_'))}&ply=${sans.length}` : to;
}

/** The opening tag the lichess puzzle database uses for a family ("Queen's Gambit" -> "Queens_Gambit"). */
export const puzzleTag = (family: string) =>
  family
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’.]/g, '')
    .replace(/\s+/g, '_');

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
