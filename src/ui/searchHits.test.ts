import { describe, expect, it } from 'vitest';
import { SearchHits } from './searchHits';

const row = (opponent: string, name: string, eco = 'B90') => ({
  opponent,
  opening: { name, family: name.split(':')[0], eco },
});
const find = (q: string, rows = GAMES) => {
  const s = new SearchHits(q);
  for (const r of rows) s.add(r);
  return s.hits().map((h) => `${h.kind} ${h.label} ${h.count ?? '-'}`);
};
const GAMES = [
  row('Sicilio', 'Sicilian Defense: Najdorf Variation'),
  row('anna', 'Sicilian Defense: Najdorf Variation'),
  row('anna', 'Sicilian Defense: Dragon Variation', 'B70'),
  row('anna', 'Sicilian Defense', 'B20'),
  row('ben', 'Italian Game', 'C50'),
];

describe('global search', () => {
  it('lists the whole opening, with all its games, before its variations', () => {
    expect(find('sicilian')).toEqual([
      'opening Sicilian Defense 4',
      'opening Sicilian Defense: Najdorf Variation 2',
      'opening Sicilian Defense: Dragon Variation 1',
    ]);
    expect(find('najdorf')).toEqual(['opening Sicilian Defense: Najdorf Variation 2']);
    expect(find('b70')).toEqual(['opening Sicilian Defense: Dragon Variation 1']);
  });
  it('finds opponents and pages', () => {
    expect(find('anna')).toEqual(['opponent anna 3']);
    expect(find('settings')).toEqual(['page Settings -']);
    expect(find('backup')).toEqual(['page Settings -']);
    expect(find('!!')).toEqual([]);
  });
});
