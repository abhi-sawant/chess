import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import rows from './lines.json';
import moveData from './opening-data.json';
import table from './openings.json';
import { lineMistakes, type OpeningData } from './pitfalls';
import {
  bookLine,
  bookMoves,
  bookPlaces,
  bookPositions,
  buildBook,
  buildCourses,
  courseHref,
  epdOf,
  exactLine,
  formatSans,
  mainLine,
  nameAhead,
  namedAt,
  nodeAt,
  ownFirst,
  puzzleTag,
  puzzleTags,
  slugify,
  trapSide,
  type LineRow,
} from './courses';

const courses = buildCourses(rows as unknown as LineRow[]);
const data = moveData as unknown as OpeningData;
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

  it('opens every course on a line through its own position', () => {
    for (const c of courses) {
      const book = buildBook(c, moveData as unknown as OpeningData);
      const line = bookLine(book, '', c.root);
      expect(line.slice(0, c.root.length), c.family).toEqual(c.root);
      const end = nodeAt(book, line);
      expect(end?.children, c.family).toEqual([]);
      expect(namedAt(book, line)?.family, c.family).toBe(c.family);
      // an address that isn't a line falls back to the same one
      expect(bookLine(book, 'e4_e4', c.root)).toEqual(line);
    }
  }, 30_000);

  it('starts openings with a rare shortest line on their usual moves', () => {
    const start = (family: string) => {
      const c = course(family);
      return formatSans(bookLine(buildBook(c, moveData as unknown as OpeningData), '', c.root));
    };
    expect(start('English Opening')).toMatch(/^1\.c4 e5 2\.Nc3/);
    expect(start('Latvian Gambit')).toMatch(/^1\.e4 e5 2\.Nf3 f5 3\.Nxe5/);
    expect(start('Colle System')).toMatch(/^1\.d4 g6 2\.Nf3 Bg7 3\.e3 c5 4\.Bd3/);
    expect(start('Pterodactyl Defense')).toMatch(/^1\.e4 g6 2\.d4 Bg7 3\.Nc3 c5/);
    expect(start('Old Indian Defense')).toMatch(/^1\.d4 Nf6 2\.c4 d6 3\.Nc3/);
    expect(start('Neo-Grünfeld Defense')).toMatch(/^1\.d4 Nf6 2\.c4 g6 3\.g3 d5 4\.Bg2/);
    expect(start('English Defense')).toMatch(/^1\.d4 e6 2\.c4 b6 3\.e4 Bb7/);
  });

  it('extends moves from an address, along the default line while they agree with it', () => {
    const c = course('English Opening');
    const book = buildBook(c, moveData as unknown as OpeningData);
    expect(bookLine(book, 'c4', c.root)).toEqual(bookLine(book, '', c.root));
    // the book also holds 1.e4 move orders, which stay reachable
    expect(bookLine(book, 'e4', c.root)[0]).toBe('e4');
    expect(bookLine(book, 'c4_c5', c.root).slice(0, 2)).toEqual(['c4', 'c5']);
  });

  it('finds the course of every opening a game can be detected as', () => {
    const slugs = new Set(courses.map((c) => c.slug));
    const names = Object.values(table as unknown as Record<string, [string, string, number]>).map((r) => r[1]);
    for (const name of new Set([...names, ...rows.map((r) => r[1])])) {
      const slug = /^\/openings\/learn\/([a-z0-9-]+)$/.exec(courseHref(name))?.[1];
      expect(slugs.has(slug!), name).toBe(true);
    }
  });

  it('links a variation at its own position', () => {
    const c = course('Sicilian Defense');
    const najdorf = c.lines.find((l) => l.name === 'Sicilian Defense: Najdorf Variation')!;
    const url = new URL(courseHref(najdorf.name, najdorf.sans), 'http://x');
    expect(url.pathname).toBe('/openings/learn/sicilian-defense');
    const ply = Number(url.searchParams.get('ply'));
    const line = bookLine(buildBook(c), url.searchParams.get('m')!, c.root);
    const chess = new Chess();
    for (const san of line.slice(0, ply)) chess.move(san);
    expect((table as unknown as Record<string, unknown[]>)[epdOf(chess.fen())][1]).toBe(najdorf.name);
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

  it('starts a trap on the side that springs it', () => {
    const sides = courses.flatMap((c) => c.traps.map((t) => [t.name, trapSide(t, data)] as const));
    const side = (name: string) => sides.find(([n]) => n.includes(name))?.[1];
    expect(side("Noah's Ark")).toBe('black');
    expect(side('Mortimer')).toBe('black');
    expect(side("Fool's Mate")).toBe('black');
    expect(side('Berlin Defense, Tarrasch')).toBe('white');
    expect(side("Brigg's")).toBe('white');
    expect(side('Sea-Cadet')).toBe('white');
    expect(side('Magnus Smith')).toBe('white');
    expect(side('Lasker')).toBe('black');
    expect(side('Meadow Hay')).toBe('black');
    // whoever springs it doesn't make the line's last known mistake
    for (const t of courses.flatMap((c) => c.traps)) {
      const last = lineMistakes(data, t.sans).at(-1);
      if (last) expect(trapSide(t, data), t.name).toBe(last.ply % 2 === 0 ? 'black' : 'white');
    }
  });

  it('never drills a mistake of the learner on a default line', () => {
    for (const c of courses) {
      const line = bookLine(buildBook(c, data), '', c.root, { side: c.side, data });
      const own = lineMistakes(data, line.slice()).filter(
        (m) => m.ply >= c.root.length && (m.ply % 2 === 0) === (c.side === 'white'),
      );
      expect(own, c.family).toEqual([]);
      expect(line.slice(0, c.root.length), c.family).toEqual(c.root);
    }
    const vienna = course('Vienna Game');
    expect(formatSans(bookLine(buildBook(vienna, data), '', vienna.root, { side: 'white', data }))).toBe(
      '1.e4 e5 2.Nc3 Nc6 3.Bc4 Nf6',
    );
  }, 30_000);

  it('offers the book moves of every move order that reaches a position', () => {
    const [c] = buildCourses([
      ['D00', 'X', 'd4 d5 Nf3'],
      ['D01', 'X: A', 'd4 d5 Nf3 Nf6 c4 e6'],
      ['D02', 'X: B', 'Nf3 d5 d4 Nf6 g3'],
      ['D03', 'X: C', 'Nf3 d5 d4 Nf6 c4 c6'],
    ]);
    const book = buildBook(c);
    const own = ['Nf3', 'd5', 'd4', 'Nf6'];
    const all = bookPlaces(book).get(nodeAt(book, own)!.epd)!;
    expect(all).toHaveLength(2);
    const mine = ownFirst(all, own);
    expect(mine[0].path).toEqual(own);
    expect(bookMoves(mine).map((m) => [m.san, m.size, m.ahead?.variation])).toEqual([
      ['c4', 2, 'C'],
      ['g3', 1, 'B'],
    ]);
    // a line in a move order the book doesn't hold goes on from its position
    expect(bookLine(book, 'd4_Nf6_Nf3_d5', c.root).slice(0, 5)).toEqual(['d4', 'Nf6', 'Nf3', 'd5', 'c4']);
  });

  it('practises the moves of a card as they are, however far the book goes on', () => {
    const italian = course('Italian Game');
    const book = buildBook(italian, data);
    expect(bookLine(book, 'e4_e5_Nf3_Nc6_Bc4', italian.root).length).toBeGreaterThan(5);
    expect(exactLine('e4_e5_Nf3_Nc6_Bc4')).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
    expect(exactLine('e4_e4')).toBeUndefined();
    expect(exactLine('')).toBeUndefined();
  });

  it('finds the puzzles of an opening under all its names', () => {
    const known = [
      'Russian_Game',
      'Petrovs_Defense',
      'London_System',
      'London_System_with_Bd3',
      'Queens_Pawn_Mengarini_Attack',
    ];
    expect(puzzleTags(course("Petrov's Defense"), known)).toEqual(['Petrovs_Defense', 'Russian_Game']);
    expect(puzzleTags(course('London System'), known)).toEqual(['London_System', 'London_System_with_Bd3']);
    expect(puzzleTags(course("Queen's Pawn, Mengarini Attack"), known)).toEqual(['Queens_Pawn_Mengarini_Attack']);
    expect(puzzleTags(course('Basque Opening'), known)).toEqual([]);
  });

  it('adds the side to a course address', () => {
    expect(courseHref('Sicilian Defense: Najdorf Variation', undefined, 'white')).toBe(
      '/openings/learn/sicilian-defense?as=white',
    );
    expect(courseHref('Sicilian Defense', ['e4', 'c5'], 'black')).toBe(
      '/openings/learn/sicilian-defense?m=e4_c5&ply=2&as=black',
    );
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
