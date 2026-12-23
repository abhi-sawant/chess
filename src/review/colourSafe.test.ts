import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyBoardLook, BOARD_COLORS } from './uiPrefs';

// The colours are tokens in styles.css. This checks the promise of the colour-blind safe palette: colours that mean
// different things stay apart for people who see no red, no green or no blue.
const css = readFileSync('src/styles.css', 'utf8');
const block = (selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  expect(at, selector).toBeGreaterThan(-1);
  const body = css.slice(at, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
};
const standard = block(
  '/* engine arrows (review/arrows.ts), marked squares, drawn shapes and move classes (review/clsStyle.ts) */\n:root',
);
const safe = { ...standard, ...block(":root[data-palette='safe']") };

/** What each kind of eye makes of linear RGB (Machado, Oliveira and Fernandes 2009, full severity). */
const EYES = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
function oklab(hex: string, m: number[]) {
  const c = linear(hex);
  const [r, g, b] = [0, 3, 6].map((i) => Math.min(1, Math.max(0, m[i] * c[0] + m[i + 1] * c[1] + m[i + 2] * c[2])));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const q = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * q - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * q + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * q - 0.808675766 * s,
  ];
}
/** Smallest distance over every kind of eye; about 2 is just noticeable. */
const apart = (a: string, b: string) =>
  Math.min(
    ...Object.values(EYES).map((m) => {
      const [x, y] = [oklab(a, m), oklab(b, m)];
      return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) * 100;
    }),
  );
const pick = (of: Record<string, string>, prefix: string, names: string[]) =>
  names.map((n) => {
    expect(of[`${prefix}-${n}`], `--${prefix}-${n}`).toBeDefined();
    return of[`${prefix}-${n}`];
  });
const pairs = (xs: string[]) => xs.flatMap((a, i) => xs.slice(i + 1).map((b) => apart(a, b)));

const ARROWS = ['best', 'only', 'alternative', 'threat'];
const GOOD = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced'];
const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder'];

describe('the colour-blind safe palette', () => {
  it('keeps the engine arrows, the marks and the drawn shapes apart', () => {
    expect(Math.min(...pairs(pick(safe, 'arrow', ARROWS)))).toBeGreaterThan(10);
    expect(Math.min(...pairs(pick(safe, 'mark', ['wrong', 'right'])))).toBeGreaterThan(20);
    expect(Math.min(...pairs(pick(safe, 'brush', ['green', 'red', 'blue', 'yellow'])))).toBeGreaterThan(10);
    // which the standard one does not do
    expect(Math.min(...pairs(pick(standard, 'arrow', ARROWS)))).toBeLessThan(8);
  });
  it('keeps the errors apart from the good moves and from each other', () => {
    const cross = (of: Record<string, string>) =>
      Math.min(...pick(of, 'cls', GOOD).flatMap((a) => pick(of, 'cls', BAD).map((b) => apart(a, b))));
    expect(cross(safe)).toBeGreaterThan(9);
    expect(Math.min(...pairs(pick(safe, 'cls', BAD)))).toBeGreaterThan(10);
    expect(cross(standard)).toBeLessThan(4);
  });
  it('shows the arrows on the squares of every board', () => {
    for (const c of BOARD_COLORS) {
      const sq = block(`[data-board='${c}']`);
      const squares = pick(sq, 'sq', ['light', 'dark', 'hl-light', 'hl-dark']);
      for (const a of [...pick(standard, 'arrow', ARROWS), ...pick(safe, 'arrow', ARROWS)])
        for (const s of squares) expect(apart(a, s), `${a} on ${c} ${s}`).toBeGreaterThan(6);
    }
  });
});

describe('the look of the boards', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('is put on the page for every board to follow', () => {
    const dataset: Record<string, string> = {};
    vi.stubGlobal('document', { documentElement: { dataset } });
    applyBoardLook({ boardColor: 'blue', coordinates: false, safeColors: true });
    expect(dataset).toEqual({ board: 'blue', coords: 'off', palette: 'safe' });
    applyBoardLook({ boardColor: 'green', coordinates: true, safeColors: false });
    expect(dataset).toEqual({ board: 'green', coords: 'on', palette: 'standard' });
  });
});
