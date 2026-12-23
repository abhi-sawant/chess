import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { moveText } from '../import/gameTags';
import { byShape, hasShape, SHAPE_LABEL, SHAPES } from '../stats/gameShape';
import type { GameFact } from './gameFacts';
import { shapeFact } from './shapeFacts';

const shape = (line: string) => shapeFact(line.split(' '));

it('reads castling and the queens leaving from the moves', () => {
  const italian = 'e4 e5 Nf3 Nc6 Bc4 Bc5 O-O Qe7 d3 b6 Nc3 Bb7 h3 O-O-O';
  expect(shape(italian)).toEqual({ w: 'k', b: 'q' });
  expect(shape('e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 Qe2 Qe7 d3 Nf6 Qxe7+ Bxe7')?.q).toBe(14);
  // a new queen puts them back on the board
  const queens = 'd4 e5 dxe5 d6 exd6 Kd7 dxc7 Kc6 cxd8=Q Kb6 Qxc8 Nc6 Qxa8';
  expect(shape(queens)?.q).toBeUndefined();
  expect(shapeFact(['e4', 'nonsense'])).toBeUndefined();
  expect(shapeFact([])).toBeUndefined();
});

it('puts every real game in one group of each kind', () => {
  const months = JSON.parse(readFileSync('demo-data.json', 'utf8')) as Record<string, { games: { pgn: string }[] }>;
  const games = Object.values(months)
    .flatMap((m) => m.games)
    .filter((_, i) => i % 8 === 0)
    .map(({ pgn }, i) => {
      const moves = moveText(pgn)
        .split(/\s+/)
        .filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
      return { id: String(i), myColor: 'white', myResult: 'win', shape: shapeFact(moves) } as GameFact;
    });
  expect(games.length).toBeGreaterThan(300);
  expect(games.every((g) => g.shape)).toBe(true);
  const total = (rows: { games: number }[]) => rows.reduce((n, r) => n + r.games, 0);
  const by = byShape(games);
  for (const rows of [by.castling, by.queens, by.endgames]) expect(total(rows)).toBe(games.length);
  // the filter of the Games page counts the same games
  for (const row of [...by.castling, ...by.queens, ...by.endgames])
    expect(games.filter((g) => hasShape(g, row.key as (typeof SHAPES)[number])).length).toBe(row.games);
  expect(Object.keys(SHAPE_LABEL).sort()).toEqual([...SHAPES].sort());
  expect(by.endgames.find((r) => r.key === 'endRook')!.games).toBeGreaterThan(10);
});
