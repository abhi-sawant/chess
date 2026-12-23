import { Chess } from 'chess.js';
import { courseHref, epdOf, type CourseInfo } from './courses';
import { pitfallsAt, sharesAt, type OpeningData, type Pitfall } from './pitfalls';

/** Where a game left the opening book (every named line of every opening, not only the game's own). */
export interface BookExit {
  /** the moves up to the last book position */
  path: string[];
  /** the first move out of the book; undefined when the book itself ends there, so nobody left it */
  san?: string;
  by?: 'white' | 'black';
  /** the book's moves there, the most played first; `share` in % of club players' games, where it is known */
  book: { san: string; share?: number }[];
  /** the move is a common mistake, with its refutation */
  pitfall?: Pitfall;
}

/** The deepest named line has 36 half-moves. */
const MAX_PLIES = 40;

/** Every position on a line, without a board: replaying all lines on one takes more than a second. */
interface Orders {
  /** the next moves by move order ("e4 e5 ") */
  next: Map<string, Set<string>>;
  /** `movesOf` each position: the same moves in another order nearly always lead to the same position */
  sets: Set<string>;
}
const orders = new WeakMap<readonly CourseInfo[], Orders>();

const movesOf = (sans: readonly string[]) =>
  [0, 1]
    .map((side) =>
      sans
        .filter((_, i) => i % 2 === side)
        .sort()
        .join(' '),
    )
    .join('|');

function ordersOf(courses: readonly CourseInfo[]): Orders {
  let out = orders.get(courses);
  if (out) return out;
  orders.set(courses, (out = { next: new Map(), sets: new Set() }));
  for (const { lines } of courses)
    for (const { sans } of lines) {
      let at = '';
      sans.forEach((san, i) => {
        const next = out.next.get(at);
        if (next) next.add(san);
        else out.next.set(at, new Set([san]));
        out.sets.add(movesOf(sans.slice(0, i + 1)));
        at += `${san} `;
      });
    }
  return out;
}

/**
 * The first move of a game that no named line has. A game that comes back to the book by another move order had not left
 * it. `named`: half-moves up to the last position with a name of its own (`Game.opening.plies`). Null when the game
 * ended in the book, or its moves can't be replayed.
 */
export function bookExit(
  sans: readonly string[],
  named: number,
  courses: readonly CourseInfo[],
  data: OpeningData,
): BookExit | null {
  const { next, sets } = ordersOf(courses);
  const c = new Chess();
  let last: { ply: number; epd: string; order: string } = { ply: 0, epd: '', order: '' };
  let order = '';
  try {
    for (let i = 0; i <= Math.min(sans.length, MAX_PLIES); i++) {
      const epd = epdOf(c.fen());
      if (i <= named || data.played[epd] || sets.has(movesOf(sans.slice(0, i)))) last = { ply: i, epd, order };
      if (i === sans.length) break;
      c.move(sans[i]);
      order += `${sans[i]} `;
    }
  } catch {
    return null;
  }
  const { ply, epd } = last;
  if (ply >= sans.length) return null;
  const path = sans.slice(0, ply);
  const shares = sharesAt(data, epd);
  const bad = pitfallsAt(data, epd);
  const book = [...new Set([...shares.keys(), ...(next.get(last.order) ?? [])])]
    .filter((san) => !bad.some((p) => p.san === san))
    .map((san) => ({ san, share: shares.get(san) }))
    .sort((a, b) => (b.share ?? 0) - (a.share ?? 0));
  const san = sans[ply];
  const pitfall = bad.find((p) => p.san === san);
  if (!book.length && !pitfall) return { path, book };
  return { path, san, by: ply % 2 === 0 ? 'white' : 'black', book, pitfall };
}

/** Where the line is studied: at the last book position, on the mistake when it is a known one. */
export function bookExitHref(e: BookExit, opening: string, as?: 'white' | 'black'): string {
  const href = courseHref(opening, e.path, as);
  return e.pitfall && e.path.length ? `${href}&pit=${encodeURIComponent(e.pitfall.san)}` : href;
}
