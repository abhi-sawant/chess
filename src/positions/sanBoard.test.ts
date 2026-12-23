import { readFileSync } from 'node:fs';
import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { moveText } from '../import/gameTags';
import { keyOf, SanBoard } from './sanBoard';

/** A sample of the real games in demo-data.json, as SAN. */
function games(every: number): string[][] {
  const months = JSON.parse(readFileSync('demo-data.json', 'utf8')) as Record<string, { games: { pgn: string }[] }>;
  return Object.values(months)
    .flatMap((m) => m.games)
    .filter((_, i) => i % every === 0)
    .map(({ pgn }) =>
      moveText(pgn)
        .split(/\s+/)
        .filter((t) => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t)),
    );
}

/** Plays the moves on both boards; the ply where they differ, or undefined. */
function differs(sans: string[], fen?: string): number | undefined {
  const c = new Chess(fen);
  const b = new SanBoard(c.fen());
  for (const [i, san] of sans.entries()) {
    c.move(san);
    if (!b.play(san) || b.key !== keyOf(c.fen())) return i + 1;
    if (
      b.count.reduce((n, x) => n + x, 0) !==
      c
        .fen()
        .split(' ')[0]
        .replace(/[^a-z]/gi, '').length
    )
      return i + 1;
  }
  return undefined;
}

describe('SanBoard', () => {
  it('reaches the positions chess.js reaches in real games', () => {
    const sample = games(Number(process.env.EVERY ?? 60));
    expect(sample.length).toBeGreaterThan(30);
    expect(sample.map((g) => differs(g)).filter((d) => d !== undefined)).toEqual([]);
  }, 200_000);

  it('knows which piece moves when the other is pinned, castling rights, en passant and promotion', () => {
    // Nf3 can only be the knight on g1: the one on d2 is pinned
    expect(differs(['Nf3'], '4k3/8/8/b7/8/8/3N4/4K1N1 w - - 0 1')).toBeUndefined();
    expect(differs('e4 a6 e5 d5 exd6 Ra7 dxc7 Ra8 cxb8=Q Rxb8 Ke2'.split(' '))).toBeUndefined();
    // the pawn on b5 can't take en passant: it would open the rank to its king
    expect(differs(['c5'], '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 b - - 0 1')).toBeUndefined();
    expect(differs('Rxa8 Kd7 O-O'.split(' '), 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')).toBeUndefined();
  });

  it('gives one key to a position whatever the move order, and different ones otherwise', () => {
    const after = (line: string) => {
      const b = new SanBoard();
      for (const san of line.split(' ')) b.play(san);
      return b.key;
    };
    expect(after('d4 d5 c4 e6')).toBe(after('c4 e6 d4 d5'));
    expect(after('d4 d5 c4 e6')).not.toBe(after('d4 d5 c4 c6'));
    expect(after('Ke2 Ke7 Ke1 Ke8'.replace(/^/, 'e4 e5 '))).not.toBe(after('e4 e5 Nf3 Nf6 Ng1 Ng8'));
  });

  it('refuses a move that cannot be played', () => {
    expect(new SanBoard().play('Ke2')).toBe(false);
    expect(new SanBoard().play('Qh5')).toBe(false);
    expect(new SanBoard().play('--')).toBe(false);
  });

  it('keeps its keys: the stored index is made of them, so a change here needs a new INDEX_VERSION', () => {
    expect(new SanBoard().key).toBe(2502259530);
    expect(keyOf('r3k2r/8/8/8/3Pp3/8/8/R3K2R b Kq d3 0 1')).toBe(2256486658);
  });
});
