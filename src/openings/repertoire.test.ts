import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ChessDB } from '../db/schema';
import type { OpeningData } from './pitfalls';
import {
  after,
  barState,
  chosenBy,
  conflictOf,
  epdsOf,
  lineChange,
  movesFromGames,
  nextLine,
  openingMoves,
  repertoireReport,
  repId,
  type Chosen,
  type Side,
} from './repertoire';
import { clearSide, putMoves, readMyOpenings, removeMoves } from './repertoireStore';

const NOW = new Date('2026-12-01T10:00:00Z');
const NONE: OpeningData = { played: {}, pitfalls: {} };
const m = (line: string) => line.split(' ').filter(Boolean);
const at = (line: string) => epdsOf(m(line)).at(-1)!;

/** A repertoire made of these lines, added one after the other. */
function rep(side: Side, ...lines: string[]): Chosen {
  let chosen: Chosen = new Map();
  for (const line of lines)
    chosen = chosenBy([...chosen.values(), ...lineChange(side, chosen, m(line), NOW).rows], side);
  return chosen;
}
const linesOf = (side: Side, chosen: Chosen, data = NONE, games: string[] = []) =>
  repertoireReport(side, chosen, data, games)
    .lines.map((l) => l.join(' '))
    .sort();
const games = (n: number, line: string) => Array.from({ length: n }, () => openingMoves(m(line)));

describe('a line of the repertoire', () => {
  it('adds every move of the side that is missing, and names what it replaces', () => {
    const chosen = rep('white', 'e4 e5 Nf3 Nc6 Bb5');
    expect([...chosen.values()].map((r) => r.san)).toEqual(['e4', 'Nf3', 'Bb5']);
    expect(chosen.get(at('e4 e5'))).toMatchObject({ id: repId('white', at('e4 e5')), path: ['e4', 'e5'] });

    const same = lineChange('white', chosen, m('e4 e5 Nf3'), NOW);
    expect(same).toEqual({ rows: [], replaced: [] });
    const other = lineChange('white', chosen, m('e4 e5 Nf3 Nc6 Bc4 Bc5 c3'), NOW);
    expect(other.rows.map((r) => r.san)).toEqual(['Bc4', 'c3']);
    expect(other.replaced.map((r) => r.san)).toEqual(['Bb5']);
  });

  it('is found by another move order, and says where another line goes against it', () => {
    const chosen = rep('white', 'd4 d5 c4 e6 Nc3');
    expect(conflictOf(chosen, 'white', m('c4 e6 d4 d5 Nc3'))).toEqual({ ply: 0, san: 'd4' });
    expect(lineChange('white', chosen, m('d4 e6 c4 d5 Nc3'), NOW).rows.map((r) => r.san)).toEqual(['c4']);
    expect(conflictOf(chosen, 'white', m('d4 d5 c4 e6 Nf3 Nf6'))).toEqual({ ply: 4, san: 'Nc3' });
    // no move chosen there, or the other side's move
    expect(conflictOf(chosen, 'white', m('d4 f5 g3'))).toBeNull();
    expect(conflictOf(rep('black', 'e4 e5'), 'black', m('d4 d5'))).toBeNull();
  });

  it('stops at a move that can’t be played', () => {
    expect(after(at(''), 'Ke3')).toBeNull();
    expect(epdsOf(m('e4 Ke3 e5'))).toHaveLength(2);
    expect(lineChange('white', new Map(), m('e4 Ke3 d4'), NOW).rows.map((r) => r.san)).toEqual(['e4']);
  });
});

describe('barState', () => {
  const chosen = rep('white', 'e4 e5 Nf3');
  const state = (line: string, side: Side = 'white') => barState(side, chosen, m(line));
  it('tells what the button does at each position', () => {
    expect(state('')).toMatchObject({ kind: 'none', turn: true, next: 'e4' });
    expect(state('e4')).toMatchObject({ kind: 'in', turn: false, last: { san: 'e4', ply: 0 } });
    expect(state('e4 e5')).toMatchObject({ kind: 'in', next: 'Nf3', last: { san: 'e4' } });
    expect(state('e4 c5')).toMatchObject({ kind: 'in', turn: true, next: undefined });
    expect(state('e4 c5 Nf3 d6')).toMatchObject({ kind: 'add', turn: true });
    expect(state('e4 e5 Bc4 Nf6 d3')).toMatchObject({ kind: 'conflict', other: { ply: 2, san: 'Nf3' } });
    expect(barState('black', new Map(), m('e4'))).toMatchObject({ kind: 'none', turn: true });
  });
  it('adds up to the last own move, not a reply after it', () => {
    expect(
      state('e4 c5 Nf3 d6')!
        .change(NOW)
        .map((r) => r.san),
    ).toEqual(['Nf3']);
  });
});

describe('repertoireReport', () => {
  it('gives each line up to the user’s last move', () => {
    const white = rep('white', 'e4 e5 Nf3 Nc6 Bb5', 'e4 c5 Nf3', 'e4 e5 Nf3 d6 d4');
    expect(linesOf('white', white)).toEqual(['e4 c5 Nf3', 'e4 e5 Nf3 Nc6 Bb5', 'e4 e5 Nf3 d6 d4']);
    expect(linesOf('black', rep('black', 'e4 e5 Nf3 Nc6', 'd4 d5'))).toEqual(['d4 d5', 'e4 e5 Nf3 Nc6']);
    expect(repertoireReport('white', new Map(), NONE).lines).toEqual([]);
  });

  it('practises what follows a transposition once, and still every move before it', () => {
    const chosen = rep('white', 'd4 d5 c4 e6 Nc3 Nf6 Bg5', 'd4 e6 c4 d5');
    const lines = linesOf('white', chosen);
    expect(lines).toEqual(['d4 d5 c4 e6 Nc3 Nf6 Bg5', 'd4 e6 c4']);
  });

  it('ends when moves lead back to a position', () => {
    expect(linesOf('white', rep('white', 'Nf3 Nf6 Ng1 Ng8'))).toEqual(['Nf3 Nf6 Ng1']);
  });

  it('leaves out what is no longer reached, and has it again when the line is back', () => {
    const chosen = rep('white', 'e4 e5 Nf3 Nc6 Bb5');
    const d4 = rep('white', 'e4 e5 Nf3 Nc6 Bb5', 'd4');
    expect(d4.size).toBe(chosen.size);
    expect(repertoireReport('white', d4, NONE)).toMatchObject({ moves: 1, lines: [['d4']] });
    const back = chosenBy([...d4.values(), ...lineChange('white', d4, ['e4'], NOW).rows], 'white');
    expect(linesOf('white', back)).toEqual(['e4 e5 Nf3 Nc6 Bb5']);
  });

  const data: OpeningData = {
    played: {
      [at('e4')]: 'e5 50 c5 20 e6 10 a6 1',
      [at('e4 c5')]: 'Nf3 60 d4 20 Bc4 10',
      [at('e4 e6')]: 'd4 70',
      [at('e4 e5 Nf3')]: 'Nc6 60 d6 3',
    },
    pitfalls: { [at('e4 c5')]: [['Nf3', 60, 900, 40, 'm', '+0.3', '-0.9', 'd4', 'd5']] },
  };

  it('lists the popular replies without a move, the most common first', () => {
    const r = repertoireReport('white', rep('white', 'e4 e5 Nf3'), data);
    expect(r.gaps.map((g) => [g.path.join(' '), Math.round(g.reach * 100)])).toEqual([
      ['e4 e5 Nf3 Nc6', 30],
      ['e4 c5', 20],
      ['e4 e6', 10],
    ]);
    // the most played move that isn't a common mistake
    expect(r.gaps[1].suggest).toEqual({ san: 'd4', share: 20 });
    expect(r.gaps[0].suggest).toBeUndefined();
    expect(r.answered).toBe(1);
  });

  it('counts a rare reply that the user keeps meeting as a gap', () => {
    const chosen = rep('white', 'e4 e5 Nf3');
    const gapsWith = (n: number) =>
      repertoireReport('white', chosen, data, games(n, 'e4 a6 d4')).gaps.map((g) => g.path.join(' '));
    expect(gapsWith(2)).not.toContain('e4 a6');
    expect(gapsWith(3)[0]).toBe('e4 a6');
    expect(repertoireReport('white', chosen, data, games(3, 'e4 a6 d4')).gaps[0].met).toBe(3);
  });

  it('shows where the games leave it, over both move orders', () => {
    const chosen = rep('white', 'd4 d5 c4 e6 Nc3', 'd4 e6 c4');
    const list = [
      ...games(4, 'd4 d5 c4 e6 Nc3'),
      ...games(2, 'd4 d5 c4 e6 Nf3'),
      ...games(1, 'd4 e6 c4 d5 Nf3'),
      ...games(1, 'e4 e5'),
    ];
    const { departures } = repertoireReport('white', chosen, NONE, list);
    expect(departures).toEqual([
      { path: m('d4 d5 c4 e6'), san: 'Nc3', games: 7, others: [{ san: 'Nf3', games: 3 }] },
      { path: [], san: 'd4', games: 8, others: [{ san: 'e4', games: 1 }] },
    ]);
  });

  it('asks for no move once the game is over', () => {
    const list = games(5, 'f3 e5 g4 Qh4#');
    expect(repertoireReport('white', rep('white', 'f3 e5 g4'), NONE, list).gaps).toEqual([]);
  });
});

describe('movesFromGames', () => {
  const list = [
    ...games(5, 'e4 e5 Nf3 Nc6 Bb5'),
    ...games(4, 'e4 e5 Nf3 Nc6 Bc4'),
    ...games(3, 'e4 c5 Nf3'),
    ...games(2, 'e4 d5 exd5'),
    ...games(1, 'd4 d5'),
  ];
  const moves = (chosen: Chosen, data = NONE) =>
    movesFromGames('white', chosen, data, list, NOW).map((r) => [...r.path, r.san].join(' '));

  it('takes the most played move after every reply met often enough', () => {
    expect(moves(new Map())).toEqual(['e4', 'e4 e5 Nf3', 'e4 c5 Nf3', 'e4 e5 Nf3 Nc6 Bb5']);
  });
  it('keeps and follows what was chosen', () => {
    expect(moves(rep('white', 'e4 e5 Nf3 Nc6 Bc4'))).toEqual(['e4 c5 Nf3']);
    expect(moves(rep('white', 'd4'))).toEqual([]);
  });
  it('never takes a common mistake', () => {
    const at5 = at('e4 e5 Nf3 Nc6');
    const bad: OpeningData = { played: {}, pitfalls: { [at5]: [['Bb5', 9, 900, 40, 'b', '0', '-2', 'Bc4', 'a6']] } };
    expect(moves(new Map(), bad)).toContain('e4 e5 Nf3 Nc6 Bc4');
  });
});

describe('nextLine', () => {
  const line = (sans: string, due?: string) => ({ sans: m(sans), due });
  it('takes the longest due, then a new one, and not the line just played', () => {
    const lines = [
      line('e4', '2026-12-05'),
      line('d4'),
      line('c4', '2026-11-20'),
      line('f4', '2026-11-10'),
      line('b4'),
    ];
    const next = (last?: string) => nextLine(lines, NOW, last)?.sans.join(' ');
    expect(next()).toBe('f4');
    expect(next('f4')).toBe('c4');
    expect(nextLine(lines.slice(0, 2), NOW, 'd4')).toBeUndefined();
    expect(nextLine([lines[0], lines[1], lines[4]], NOW, 'd4')).toBe(lines[4]);
  });
});

describe('the stored repertoire', () => {
  const store = new ChessDB('repertoire-test');
  afterEach(() => store.repertoire.clear());
  const sans = async () => (await store.repertoire.toArray()).map((r) => r.san).sort();

  it('undoes a replaced line, a removed move and a cleared side', async () => {
    const chosen = rep('white', 'e4 e5 Nf3');
    await putMoves([...chosen.values(), ...rep('black', 'e4 c5').values()], store);
    const undo = await putMoves(lineChange('white', chosen, m('e4 e5 Bc4 Nf6 d3'), NOW).rows, store);
    expect(await sans()).toEqual(['Bc4', 'c5', 'd3', 'e4']);
    await undo();
    expect(await sans()).toEqual(['Nf3', 'c5', 'e4']);
    // the change may have been synced already: the undo has to be newer
    expect((await store.repertoire.toArray()).find((r) => r.san === 'Nf3')!.updatedAt > NOW.toISOString()).toBe(true);

    const back = await removeMoves([repId('black', at('e4'))], store);
    expect(await sans()).toEqual(['Nf3', 'e4']);
    await back();
    const all = await clearSide('white', store);
    expect(await sans()).toEqual(['c5']);
    await all();
    expect(await sans()).toEqual(['Nf3', 'c5', 'e4']);
  });

  it('reads the user’s own games by side', async () => {
    const g = (id: string, myColor: 'white' | 'black' | undefined, line: string) => ({ id, myColor, moves: m(line) });
    await store.games.bulkPut([g('a', 'white', 'e4 e5'), g('b', 'black', 'd4'), g('c', undefined, 'c4')] as never);
    expect(await readMyOpenings(store)).toEqual({ white: ['e4 e5 '], black: ['d4 '] });
    await store.games.clear();
  });
});
