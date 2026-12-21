import { describe, expect, it } from 'vitest';
import rows from './lines.json';
import {
  bookPositions,
  buildBook,
  buildCourses,
  formatSans,
  mainLine,
  nameAhead,
  namedAt,
  nodeAt,
  puzzleTag,
  slugify,
  type LineRow,
} from './courses';

const courses = buildCourses(rows as unknown as LineRow[]);
const course = (family: string) => courses.find((c) => c.family === family)!;

describe('opening courses', () => {
  it('groups every line into a family, biggest first', () => {
    expect(courses.reduce((s, c) => s + c.lines.length, 0)).toBe(rows.length);
    expect(courses.length).toBeGreaterThan(100);
    expect(courses[0].lines.length).toBeGreaterThanOrEqual(courses[1].lines.length);
    expect(new Set(courses.map((c) => c.slug)).size).toBe(courses.length);
  });

  it('knows which side chooses the opening', () => {
    expect(course('Sicilian Defense').side).toBe('black');
    expect(course('Sicilian Defense').root).toEqual(['e4', 'c5']);
    expect(course('Italian Game').side).toBe('white');
    expect(course("Queen's Gambit Declined").side).toBe('black');
    expect(course("Queen's Gambit Accepted").side).toBe('black');
    expect(course("King's Indian Defense").side).toBe('black');
    expect(course("King's Indian Attack").side).toBe('white');
    expect(course("Queen's Gambit Declined").root).toEqual(['d4', 'd5', 'c4', 'e6']);
    expect(course('Benko Gambit').side).toBe('black');
    expect(course("King's Gambit").side).toBe('white');
  });

  it('joins "with" setups to their family', () => {
    expect(courses.find((c) => c.family.includes(', with'))).toBeUndefined();
    expect(course('London System').lines.some((l) => l.variation.startsWith('with Bd3'))).toBe(true);
  });

  it('finds named traps', () => {
    expect(course('Ruy Lopez').traps.map((t) => t.variation)).toContain("Noah's Ark Trap");
  });

  it('builds a book tree whose main line follows the most named lines', () => {
    const book = buildBook(course('Sicilian Defense'));
    expect(book.size).toBe(course('Sicilian Defense').lines.length);
    const main = mainLine(book);
    expect(main.slice(0, 2)).toEqual(['e4', 'c5']);
    expect(nodeAt(book, main)?.children).toEqual([]);
    // a prefix is kept, then extended
    const najdorf = mainLine(book, ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
    expect(najdorf.length).toBeGreaterThan(10);
    expect(namedAt(book, najdorf)?.name).toMatch(/Najdorf/);
    // a move order the book doesn't hold is returned as it is
    expect(mainLine(book, ['d4'])).toEqual(['d4']);
  });

  it('names a move by the line it leads to', () => {
    const book = buildBook(course('Sicilian Defense'));
    const at = nodeAt(book, ['e4', 'c5'])!;
    expect(at.line?.name).toBe('Sicilian Defense');
    for (const c of at.children) expect(nameAhead(c)?.family).toBe('Sicilian Defense');
  });

  it('indexes book positions for transpositions', () => {
    const book = buildBook(course('Sicilian Defense'));
    const pos = bookPositions(book);
    expect(pos.get(book.epd)).toEqual([]);
    expect(pos.get(nodeAt(book, ['e4', 'c5'])!.epd)).toEqual(['e4', 'c5']);
  });

  it('formats names and moves', () => {
    expect(slugify('Kádas Opening')).toBe('kadas-opening');
    expect(slugify("Queen's Gambit Declined")).toBe('queen-s-gambit-declined');
    expect(puzzleTag("King's Pawn Game")).toBe('Kings_Pawn_Game');
    expect(puzzleTag('Caro-Kann Defense')).toBe('Caro-Kann_Defense');
    expect(formatSans(['e4', 'c5', 'Nf3'])).toBe('1.e4 c5 2.Nf3');
    expect(formatSans(['c5', 'Nf3'], 1)).toBe('1…c5 2.Nf3');
  });
});
