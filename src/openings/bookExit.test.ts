import { describe, expect, it } from 'vitest';
import { bookExit, bookExitHref } from './bookExit';
import { loadCourses, openingData } from './courses';

const at = async (moves: string, named = 0) => {
  const courses = await loadCourses();
  return bookExit(moves.split(' '), named, courses, openingData());
};

describe('bookExit', () => {
  it('names the first move out of the book, who played it and what the book has', async () => {
    const e = (await at('e4 e5 Nf3 Nc6 d4 Bd6 d5'))!;
    expect(e).toMatchObject({ path: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], san: 'Bd6', by: 'black' });
    expect(e.book[0]).toEqual({ san: 'exd4', share: 75 });
    expect(e.pitfall).toBeUndefined();
  });
  it('says when the move is a common mistake, and links to it', async () => {
    const e = (await at('e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nxd4 Qxd4 Nf6 Nc3'))!;
    expect(e).toMatchObject({ san: 'Nf6', by: 'black', pitfall: { san: 'Nf6' } });
    expect(e.pitfall!.line[0]).toBe('e5');
    expect(e.book.some((m) => m.san === 'Nf6')).toBe(false);
    expect(bookExitHref(e, 'Scotch Game', 'black')).toBe(
      '/openings/learn/scotch-game?m=e4_e5_Nf3_Nc6_d4_exd4_Nxd4_Nxd4_Qxd4&ply=9&as=black&pit=Nf6',
    );
  });
  it('knows book positions reached by another move order', async () => {
    // a Queen's Gambit Declined with the knights out first
    const e = (await at('d4 d5 c4 e6 Nf3 Nf6 Nc3 Bb4 Bg5 h6 Bh4 g5 Bg3 Ne4'))!;
    expect(e.path).toHaveLength(9);
  });
  it('blames nobody where the line itself ends', async () => {
    const e = (await at('e4 e5 Qf3 Nc6 Bc4'))!;
    expect(e).toEqual({ path: ['e4', 'e5', 'Qf3'], book: [] });
  });
  it('has nothing to say about a game that ends in the book, or whose moves are broken', async () => {
    expect(await at('e4 e5 Nf3')).toBeNull();
    expect(await at('e4 e5 Ke4')).toBeNull();
  });
});
