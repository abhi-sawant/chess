import { expect, it } from 'vitest';
import { trimSlash } from './startUrl';

it('drops the final slash of a page, not of the app root', () => {
  expect(trimSlash('/puzzles/', '/')).toBe('/puzzles');
  expect(trimSlash('/puzzles', '/')).toBe('/puzzles');
  expect(trimSlash('/', '/')).toBe('/');
  expect(trimSlash('/chess/', '/chess/')).toBe('/chess/');
  expect(trimSlash('/chess/games/', '/chess/')).toBe('/chess/games');
});
