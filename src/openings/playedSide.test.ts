import { describe, expect, it } from 'vitest';
import { sortOpenings } from './playedSide';

describe('the order of the openings table', () => {
  const rows = [
    { name: 'few', games: 3, scorePct: 10, points: -9 },
    { name: 'good', games: 50, scorePct: 60, points: 4 },
    { name: 'unrated', games: 40, scorePct: 55 },
    { name: 'bad', games: 20, scorePct: 45, points: -6 },
  ];
  const by = (...a: ['games' | 'score' | 'points', boolean]) => sortOpenings(rows, a[0], a[1], 10).map((r) => r.name);
  it('lists the most points lost first, with too few games and no points at the end', () => {
    expect(by('points', true)).toEqual(['bad', 'good', 'few', 'unrated']);
    expect(by('points', false)).toEqual(['good', 'bad', 'few', 'unrated']);
  });
  it('sorts by games and score as before', () => {
    expect(by('games', false)).toEqual(['good', 'unrated', 'bad', 'few']);
    expect(by('score', false)).toEqual(['good', 'unrated', 'bad', 'few']);
  });
});
