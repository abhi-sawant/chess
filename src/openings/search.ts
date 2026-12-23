import type { CourseInfo, OpeningLine } from './courses';

/** Search over the opening trainer's courses and lines: names in any spelling, ECO codes and moves. */

/** Lower case, without accents and punctuation; "defence" and "defense" are one word. */
export const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\bdefence\b/g, 'defense');

const MOVE = /^([kqrbn]?[a-h]?[1-8]?x?[a-h][1-8](=[qrbn])?|o-o(-o)?)$/;

interface Query {
  words: string[];
  /** the query as moves in order ("1.e4 c5" or "e4 c5"), when it is nothing else */
  moves?: string;
}

const sansText = (sans: readonly string[]) => sans.map((s) => s.replace(/[+#]/g, '').toLowerCase()).join(' ');

export function parseQuery(q: string): Query | undefined {
  const words = plain(q).split(' ').filter(Boolean);
  if (!words.length) return undefined;
  const parts = q
    .toLowerCase()
    .replace(/0-0(-0)?/g, (m) => m.replaceAll('0', 'o'))
    .replace(/\d+\s*(\.+|…)/g, ' ')
    .replace(/[+#]/g, '')
    .split(/\s+/)
    .filter(Boolean);
  return parts.length && parts.every((p) => MOVE.test(p)) ? { words, moves: parts.join(' ') } : { words };
}

/** Every word is somewhere in the name; a longer one may also run over its spaces ("carokann"). */
function inName(name: string, words: string[]): boolean {
  const spaced = plain(name);
  const joined = spaced.replaceAll(' ', '');
  return words.every((w) => spaced.includes(w) || (w.length >= 6 && joined.includes(w)));
}

const startsWithMoves = (sans: readonly string[], moves: string) => `${sansText(sans)} `.startsWith(`${moves} `);

function lineMatches(l: OpeningLine, { words, moves }: Query): boolean {
  if (moves) return startsWithMoves(l.sans, moves);
  const eco = l.eco.toLowerCase();
  // an ECO code (or its start) can stand next to words of the name
  const rest = words.filter((w) => !(/^[a-e]\d{1,2}$/.test(w) && eco.startsWith(w)));
  return !rest.length || inName(l.name, rest);
}

export interface SearchResult {
  courses: CourseInfo[];
  /** lines of the other courses, or lines the course's own name doesn't already say */
  lines: { c: CourseInfo; l: OpeningLine }[];
}

/** The courses the query names, then the lines it finds. An empty query finds every course. */
export function searchOpenings(courses: readonly CourseInfo[], q: string): SearchResult {
  const query = parseQuery(q);
  if (!query) return { courses: [...courses], lines: [] };
  const found = find(courses, query);
  // "C5" is also the start of ECO codes, but not of any line
  return query.moves && !found.courses.length && !found.lines.length ? find(courses, { words: query.words }) : found;
}

function find(courses: readonly CourseInfo[], query: Query): SearchResult {
  const found: SearchResult = { courses: [], lines: [] };
  for (const c of courses) {
    const named = !query.moves && inName(c.family, query.words);
    if (named || (query.moves && startsWithMoves(c.root, query.moves))) found.courses.push(c);
    if (named) continue; // its lines would all match
    for (const l of c.lines) if (lineMatches(l, query)) found.lines.push({ c, l });
  }
  return found;
}
