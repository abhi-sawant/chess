import { describe, expect, it } from 'vitest';
import { buildCourses, type LineRow } from './courses';
import rows from './lines.json';
import { searchOpenings } from './search';

const courses = buildCourses(rows as unknown as LineRow[]);
const find = (q: string) => {
  const r = searchOpenings(courses, q);
  return { courses: r.courses.map((c) => c.family), lines: r.lines.map((x) => x.l) };
};

describe('opening search', () => {
  it('ignores accents, punctuation and spelling variants', () => {
    expect(find('queens gambit declined').courses).toContain("Queen's Gambit Declined");
    expect(find('Queen’s Gambit').courses).toContain("Queen's Gambit Declined");
    expect(find('grunfeld').courses).toContain('Grünfeld Defense');
    expect(find('caro kann').courses).toContain('Caro-Kann Defense');
    expect(find('carokann').courses).toContain('Caro-Kann Defense');
    expect(find('sicilian defence').courses).toContain('Sicilian Defense');
  });

  it('finds variations by any words of the full name', () => {
    const { courses: c, lines } = find('sicilian najdorf');
    expect(c).toEqual([]);
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.every((l) => l.name.includes('Najdorf'))).toBe(true);
    expect(find('najdorf sicilian').lines).toHaveLength(lines.length);
    expect(find('noahs ark').lines.length).toBeGreaterThan(0);
  });

  it('finds ECO codes, alone or with a name', () => {
    const b90 = find('B90').lines;
    expect(b90.length).toBeGreaterThan(0);
    expect(b90.every((l) => l.eco === 'B90')).toBe(true);
    // also a move, but no line starts with it
    expect(find('C5').lines.some((l) => l.eco === 'C50')).toBe(true);
    expect(find('b9 najdorf').lines.every((l) => l.eco.startsWith('B9'))).toBe(true);
  });

  it('finds moves in order', () => {
    const r = find('1.e4 c5');
    expect(r.courses).toEqual(['Sicilian Defense']);
    expect(r.lines.every((l) => l.sans[0] === 'e4' && l.sans[1] === 'c5')).toBe(true);
    expect(find('e4 c5').lines).toHaveLength(r.lines.length);
    expect(find('1. e4 e5 2. Nf3 Nc6 3. Bc4').courses).toContain('Italian Game');
    // not c5 anywhere
    expect(find('d4 e6 c4 b6').courses).toEqual(['English Defense']);
  });

  it('lists the course, not each of its lines, when its name matches', () => {
    const r = find('french defense');
    expect(r.courses).toEqual(['French Defense']);
    expect(r.lines.some((l) => l.family === 'French Defense')).toBe(false);
    expect(find('').courses).toHaveLength(courses.length);
    expect(find('zzzz')).toEqual({ courses: [], lines: [] });
  });
});
