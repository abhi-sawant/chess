import { describe, expect, it } from 'vitest';
import { insightSearch, puzzlePage, sectionPage } from './subPages';

describe('sub-pages', () => {
  it('finds the listed page of a puzzle path', () => {
    expect(puzzlePage('/puzzles')).toBe('/puzzles');
    expect(puzzlePage('/puzzles/train/mix')).toBe('/puzzles/train');
    expect(puzzlePage('/puzzles/train/mine')).toBe('/puzzles/train/mine');
    expect(puzzlePage('/puzzles/train/fork')).toBe('/puzzles/themes');
    expect(puzzlePage('/puzzles/train/opening:Italian_Game')).toBe('/puzzles/openings');
    expect(puzzlePage('/puzzles/guess/abc')).toBe('/puzzles/guess');
    expect(puzzlePage('/puzzles/sets/3')).toBe('/puzzles/sets');
    expect(puzzlePage('/puzzles/p/00008')).toBe('');
  });

  it('keeps the filters when the Insights tab changes', () => {
    expect(insightSearch('?time=blitz', 'when')).toBe('?time=blitz&tab=when');
    expect(insightSearch('?tab=when', 'results')).toBe('');
  });

  it('names the section and the page', () => {
    expect(sectionPage('/insights', '?tab=time')).toEqual({ section: 'Insights', page: 'Clock' });
    expect(sectionPage('/puzzles/storm/', '')).toEqual({ section: 'Puzzles', page: 'Storm' });
    expect(sectionPage('/games', '')).toBeUndefined();
  });
});
