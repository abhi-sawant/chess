import { describe, expect, it } from 'vitest';
import { accountOf, isRated, ratingAfter, type RatingSource } from './ratingFacts';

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

  it('names the account that played', () => {
    expect(accountOf(game('x'))).toBe('Me');
    expect(accountOf(game('x', { myColor: 'black' }))).toBe('You');
    expect(accountOf(game('x', { myColor: undefined }))).toBeUndefined();
  });
});
