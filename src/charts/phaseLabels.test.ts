import { describe, expect, it } from 'vitest';
import { phaseLabels } from './phaseLabels';

describe('phaseLabels', () => {
  const text = (...a: Parameters<typeof phaseLabels>) => phaseLabels(...a).map((l) => `${l.text} ${l.anchor}`);

  it('writes both names in full, right of their lines, when there is room', () => {
    expect(text(80, 200, 340)).toEqual(['Middlegame start', 'Endgame start']);
    expect(text(80, undefined, 340)).toEqual(['Middlegame start']);
    expect(text(undefined, undefined, 340)).toEqual([]);
  });

  it('moves a name to the other side of its line before it shortens it', () => {
    expect(text(120, 150, 340)).toEqual(['Middlegame end', 'Endgame start']);
    expect(text(200, 330, 340)).toEqual(['Middlegame start', 'Endgame end']);
    expect(text(20, 60, 340)).toEqual(['Middle start', 'Endgame start']);
  });

  it('never lets them touch or leave the graph', () => {
    const w = (s: string) => ({ Middlegame: 62, Endgame: 50, Middle: 34, End: 22 })[s]!;
    for (let m = 0; m <= 340; m += 5) {
      for (let e = m; e <= 340; e += 5) {
        const spans = phaseLabels(m, e, 340).map((l) =>
          l.anchor === 'start' ? [l.x, l.x + w(l.text)] : [l.x - w(l.text), l.x],
        );
        for (const [a, b] of spans) expect(a >= 0 && b <= 340).toBe(true);
        if (spans.length === 2) expect(spans[0][1] <= spans[1][0] || spans[1][1] <= spans[0][0]).toBe(true);
      }
    }
  });
});
