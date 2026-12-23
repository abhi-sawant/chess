import { describe, expect, it } from 'vitest';
import { buildBook, buildCourses } from './courses';
import { mostlyAs, playedCourses, sortOpenings } from './playedSide';
import { isOpen, rowAt, variationRows } from './variations';

const [c] = buildCourses([
  ['B00', 'X', 'e4 c5'],
  ['B01', 'X: Main Line', 'e4 c5 Nf3 d6'],
  ['B02', 'X: Main Line, Deep', 'e4 c5 Nf3 d6 d4 cxd4'],
  ['B03', 'X: Closed', 'e4 c5 Nc3'],
]);
const rows = variationRows(buildBook(c));
const row = (name: string) => rows.find((r) => r.line.variation === name)!;

describe('the variations of a course', () => {
  it('puts every line inside the last named one before it, with the moves that differ', () => {
    expect(rows.map((r) => [r.line.variation, r.inside.length, r.moves.join(' '), r.branches])).toEqual([
      ['', 0, 'e4 c5', true],
      ['Main Line', 1, 'Nf3 d6', true],
      ['Main Line, Deep', 2, 'd4 cxd4', false],
      ['Closed', 1, 'Nc3', false],
    ]);
  });

  it('finds the line of the position on the board', () => {
    expect(rowAt(rows, ['e4'])).toBeUndefined();
    expect(rowAt(rows, ['e4', 'c5', 'Nf3'])).toBe(rows[0]);
    expect(rowAt(rows, ['e4', 'c5', 'Nf3', 'd6', 'c3'])).toBe(row('Main Line'));
  });

  it('unfolds the way to that line, and what the user unfolds', () => {
    const none = new Map<string, boolean>();
    // the row that holds the whole course is open from the start
    expect(rows.map((r) => isOpen(r, rows, undefined, none))).toEqual([true, false, false, false]);
    expect(isOpen(row('Main Line'), rows, row('Main Line, Deep'), none)).toBe(true);
    expect(isOpen(row('Main Line'), rows, undefined, new Map([[row('Main Line').key, true]]))).toBe(true);
  });
});

it('knows the side an opening is mostly played from', () => {
  const g = (family: string, myColor: 'white' | 'black') => ({
    myResult: 'win' as const,
    myColor,
    opening: { eco: '', name: family, family },
  });
  const m = playedCourses([
    g('London System', 'white'),
    g('London System, with Bd3', 'white'),
    g('London System', 'black'),
    g('Y', 'white'),
    g('Y', 'black'),
  ]);
  expect(m.get('London System')).toEqual({ games: 3, white: 2, black: 1 });
  expect(mostlyAs(m.get('London System'))).toBe('white');
  expect(mostlyAs(m.get('Y'))).toBeUndefined();
  expect(mostlyAs(m.get('Z'))).toBeUndefined();
});

it('sorts openings, with the ones of too few games last by score', () => {
  const list = [
    { n: 'a', games: 50, scorePct: 40 },
    { n: 'b', games: 20, scorePct: 60 },
    { n: 'c', games: 1, scorePct: 100 },
  ];
  const by = (...a: ['games' | 'score', boolean]) =>
    sortOpenings(list, ...a, 10)
      .map((x) => x.n)
      .join('');
  expect([by('games', false), by('games', true), by('score', false), by('score', true)]).toEqual([
    'abc',
    'cba',
    'bac',
    'abc',
  ]);
});
