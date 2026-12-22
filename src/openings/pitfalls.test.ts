import { describe, expect, it } from 'vitest';
import { bookPositions, buildBook, buildCourses, mainLine } from './courses';
import {
  coursePitfalls,
  isSuspect,
  judgePitfall,
  pitfallsAt,
  pitfallUcis,
  playedPitfall,
  popularMoves,
  scoreText,
  sharesAt,
  type OpeningData,
} from './pitfalls';

// 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4 4.Nxe5 (the Blackburne Shilling trap): 4...Qg5 wins
const SHILLING = 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1';
const nxe5 = { san: 'Nxe5', white: 300, draws: 20, black: 680 };

describe('pitfalls', () => {
  it('judges popular moves only', () => {
    const m = (san: string, n: number) => ({ san, white: n, draws: 0, black: 0 });
    expect(popularMoves([m('a3', 60), m('b3', 99), m('c3', 100)], 1000).map((x) => x.san)).toEqual(['c3']);
    expect(popularMoves([m('a3', 400), m('b3', 500)], 10_000).map((x) => x.san)).toEqual(['b3']);
  });

  it('keeps mistakes and blunders with their refutation', () => {
    const before = { score: { cp: 120 }, pv: ['f3d4'] };
    const after = { score: { cp: -150 }, pv: ['d8g5', 'e5f7', 'g5g2', 'h1f1', 'g2e4', 'c4e2', 'd4f3', 'e2f3'] };
    const row = judgePitfall(SHILLING, nxe5, 4000, before, after)!;
    expect(row.slice(0, 8)).toEqual(['Nxe5', 25, 1000, 31, 'b', '+1.2', '-1.5', 'Nxd4']);
    // odd length: the punishing side has the last word, here mate
    expect(row[8]).toBe('Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#');
  });

  it('drops inaccuracies and the engine move', () => {
    const line = ['d8g5', 'e5f7'];
    expect(
      judgePitfall(SHILLING, nxe5, 4000, { score: { cp: 60 }, pv: ['f3d4'] }, { score: { cp: 0 }, pv: line }),
    ).toBeNull();
    expect(
      judgePitfall(SHILLING, nxe5, 4000, { score: { cp: 120 }, pv: ['f3e5'] }, { score: { cp: -150 }, pv: line }),
    ).toBeNull();
  });

  it('suspects a loss for the side that moved', () => {
    expect(isSuspect({ cp: 50 }, { cp: -100 }, true)).toBe(true);
    expect(isSuspect({ cp: 50 }, { cp: -100 }, false)).toBe(false);
    expect(isSuspect({ cp: 0 }, { mate: 3 }, false)).toBe(true);
  });

  it('writes scores from the view of White', () => {
    expect([{ cp: 34 }, { cp: -151 }, { cp: 2 }, { mate: -4 }].map((e) => scoreText(e))).toEqual([
      '+0.3',
      '-1.5',
      '0.0',
      '#-4',
    ]);
  });
});

describe('opening data in a course', () => {
  const [course] = buildCourses([
    ['C50', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
    ['C50', 'Italian Game: A', 'e4 e5 Nf3 Nc6 Bc4 Be7 d3'],
    ['C50', 'Italian Game: B', 'e4 e5 Nf3 Nc6 Bc4 Be7 O-O'],
    ['C50', 'Italian Game: C', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
    ['C50', 'Italian Game: D', 'e4 e5 Nf3 Nc6 Bc4 Nd4'],
  ]);
  const plain = buildBook(course);
  const at = [...bookPositions(plain)].find(([, p]) => p.length === 5)![0];
  const data: OpeningData = {
    played: { [at]: 'Nd4 50 Bc5 40 Be7 10' },
    pitfalls: {
      [at]: [['Nd4', 50, 900, 40, 'm', '+0.2', '+1.3', 'Bc5', 'Nxd4']],
      [plain.epd]: [['g4', 5, 5000, 40, 'm', '+0.3', '-1.0', 'e4', 'd5']],
    },
  };

  it('orders book moves by how often they are played, a mistake last', () => {
    expect(mainLine(plain).slice(5)).toEqual(['Be7', 'd3']);
    const book = buildBook(course, data);
    expect(mainLine(book).slice(5)).toEqual(['Bc5']);
    expect(sharesAt(data, at).get('Bc5')).toBe(40);
  });

  it('keeps showing a mistake while its refutation is played', () => {
    const played = (sans: string[]) => playedPitfall(data, [at, 'x', 'y'], sans);
    expect(played(['Nd4'])).toMatchObject({ at: 0, p: { best: 'Bc5' } });
    expect(played(['Nd4', 'Nxd4'])).toMatchObject({ at: 0 });
    expect(played(['Nd4', 'O-O'])).toBeUndefined();
    expect(played(['Nd4', 'Nxd4', 'exd4'])).toBeUndefined();
    expect(played(['Bc5'])).toBeUndefined();
  });

  it('lists the mistakes of the course, not those before its first own position', () => {
    const list = coursePitfalls(data, bookPositions(plain), course.root.length);
    expect(list.map((p) => p.san)).toEqual(['Nd4']);
    expect(list[0].path).toHaveLength(5);
    expect(pitfallsAt(data, at)[0]).toMatchObject({ cls: 'mistake', best: 'Bc5', line: ['Nxd4'] });
    expect(pitfallUcis(list[0])).toEqual(['c6d4', 'f3d4']);
  });
});
