import { describe, expect, it } from 'vitest';
import { cleanPath, pageTitle } from './pageTitle';

describe('pageTitle', () => {
  it('names fixed pages, also with a final slash or capital letters', () => {
    for (const p of ['/games', '/games/', '/Games', '/GAMES//']) expect(pageTitle(p)).toBe('Games');
    expect(pageTitle('/')).toBe('Overview');
    expect(pageTitle('/Openings/Learn/')).toBe('Opening trainer');
  });
  it('tells the To review list from the games', () => {
    expect(pageTitle('/games/', '?review=todo&page=2')).toBe('To review');
    expect(pageTitle('/games', '?review=reviewed')).toBe('Games');
  });
  it('names pages with a parameter', () => {
    expect(pageTitle('/game/AbC/review/')).toBe('Game review');
    expect(pageTitle('/puzzles/train/opening:Italian_Game')).toBe('Training');
    expect(pageTitle('/openings/learn/italian-game')).toBe('Opening trainer');
  });
  it('has no name for unknown paths', () => {
    for (const p of ['/nope', '/game/x', '/puzzles/p/a/b', '/games/x']) expect(pageTitle(p)).toBeUndefined();
  });
  it('cleans a path', () => expect(cleanPath('/')).toBe('/'));
});
