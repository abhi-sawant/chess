import { describe, expect, it } from 'vitest';
import { accountOf, endedAt, endingOf, isRated, ratingAfter, type RatingSource } from './ratingFacts';

const game = (event: string, over: Partial<RatingSource> = {}): RatingSource => ({
  platform: 'lichess',
  white: 'Me',
  black: 'You',
  myColor: 'white',
  myRating: 1500,
  pgn: `[Event "${event}"]\n[WhiteRatingDiff "+7"]\n[BlackRatingDiff "-6"]\n\n1. e4 *`,
  ...over,
});

describe('rating facts', () => {
  it('reads casual games from the site flag, or from the Lichess event', () => {
    expect(isRated(game('Rated Blitz game'))).toBe(true);
    expect(isRated(game('casual rapid game'))).toBe(false);
    expect(isRated(game('Hourly Blitz Arena'))).toBeUndefined();
    expect(isRated(game('Hourly Blitz Arena', { rated: false }))).toBe(false);
    expect(isRated(game('Casual evening', { platform: 'other' }))).toBeUndefined();
  });

  it('adds the change to a Lichess rating, for your side only', () => {
    expect(ratingAfter(game('Rated Blitz game'))).toBe(1507);
    expect(ratingAfter(game('Rated Blitz game', { myColor: 'black' }))).toBe(1494);
    expect(ratingAfter(game('Casual Blitz game', { pgn: '1. e4 *' }))).toBeUndefined();
    expect(ratingAfter(game('Live Chess', { platform: 'chesscom' }))).toBeUndefined();
  });

  it('reads the end of a correspondence game', () => {
    const daily = (pgn: string) => endedAt({ timeClass: 'daily', pgn });
    expect(daily('[EndDate "2026.05.02"]\n[EndTime "14:55:30"]\n')).toBe('2026-05-02T14:55:30Z');
    expect(daily('[EndDate "2026.05.02"]\n[EndTime "9:08:07 GMT+0000"]\n')).toBe('2026-05-02T09:08:07Z');
    expect(daily('[EndDate "2026.31.02"]\n')).toBeUndefined();
    expect(daily('1. e4 *')).toBeUndefined();
    expect(endedAt({ timeClass: 'daily', endedAt: '2026-05-03T00:00:01Z', pgn: '' })).toBe('2026-05-03T00:00:01Z');
    expect(endedAt({ timeClass: 'rapid', pgn: '[EndDate "2026.05.02"]\n' })).toBeUndefined();
  });

  it('says when a file does not tell how the game ended', () => {
    const ending = (platform: 'other' | 'lichess' | 'chesscom', pgn: string, termination = 'resignation' as const) =>
      endingOf({ platform, termination, pgn });
    expect(ending('other', '[Event "Club"]\n')).toBe('other');
    expect(ending('other', '[Termination "normal"]\n')).toBe('other');
    expect(ending('other', '[Termination "White won by resignation"]\n')).toBe('resignation');
    expect(ending('lichess', '[Termination "Normal"]\n')).toBe('resignation');
    expect(ending('chesscom', '')).toBe('resignation');
    expect(endingOf({ platform: 'other', termination: 'checkmate', pgn: '' })).toBe('checkmate');
  });

  it('names the account that played', () => {
    expect(accountOf(game('x'))).toBe('Me');
    expect(accountOf(game('x', { myColor: 'black' }))).toBe('You');
    expect(accountOf(game('x', { myColor: undefined }))).toBeUndefined();
  });
});
