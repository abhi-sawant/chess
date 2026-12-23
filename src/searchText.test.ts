import { describe, expect, it } from 'vitest';
import { foldText, hasWords, searchWords } from './searchText';

const finds = (query: string, text: string) => hasWords(foldText(text), searchWords(query));

describe('search text', () => {
  it('ignores punctuation, accents, case and word order', () => {
    expect(finds('caro kann', 'Caro-Kann Defense: Advance Variation')).toBe(true);
    expect(finds('queens gambit', "Queen's Gambit Declined")).toBe(true);
    expect(finds('Queen’s Gambit', "Queen's Gambit Declined")).toBe(true);
    expect(finds('grunfeld', 'Grünfeld Defense')).toBe(true);
    expect(finds('defense sicilian', 'Sicilian Defense: Najdorf Variation')).toBe(true);
    expect(finds('player_ab', 'player_ab12 other')).toBe(true);
    expect(finds('Lodz', 'Łódź')).toBe(true);
  });

  it('still needs every word', () => {
    expect(finds('sicilian dragon', 'Sicilian Defense: Najdorf Variation')).toBe(false);
  });

  it('has no words for a search of signs only', () => {
    expect(searchWords(" -' ")).toEqual([]);
  });
});
