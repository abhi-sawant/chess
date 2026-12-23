import { afterEach, describe, expect, it, vi } from 'vitest';
import { bandsText, explorerGroup, RATING_CHOICES, ratingBands } from './explorerGroups';
import { loadUi } from './uiPrefs';

describe('explorer groups', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('takes the bands around a Lichess rating', () => {
    expect(ratingBands('near', { rating: 1450, platform: 'lichess' })).toEqual([1200, 1400, 1600]);
    expect(ratingBands('near', { rating: 700, platform: 'lichess' })).toEqual([0, 1000, 1200]);
    expect(ratingBands('near', { rating: 2700, platform: 'lichess' })).toEqual([2000, 2200, 2500]);
  });
  it('looks higher for a Chess.com rating, and at club players without one', () => {
    expect(ratingBands('near', { rating: 1050, platform: 'chesscom' })).toEqual([1000, 1200, 1400]);
    expect(ratingBands('near', null)).toEqual([1200, 1400, 1600]);
  });
  it('says which ratings those are', () => {
    expect(RATING_CHOICES.map((r) => bandsText(ratingBands(r)))).toEqual([
      '1200–1800',
      'All ratings',
      'under 1200',
      '1200–1600',
      '1600–2000',
      '2000+',
    ]);
  });
  it('makes the request parameters', () => {
    expect(explorerGroup('1200', 'standard')).toEqual({ ratings: '1200,1400', speeds: 'blitz,rapid,classical' });
  });
  it('falls back to the default for a stored choice it does not know', () => {
    const saved = { explorerRatings: '2500', explorerSpeeds: 'rapid', arrows: false };
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(saved) });
    expect(loadUi()).toMatchObject({ explorerRatings: 'near', explorerSpeeds: 'rapid', arrows: false });
  });
});
