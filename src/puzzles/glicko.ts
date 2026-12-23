// Glicko-2 (Glickman, "Example of the Glicko-2 system"). Puzzle ratings are fixed; only the player moves.
import type { Glicko } from './types';

const SCALE = 173.7178;
export const DEFAULT_GLICKO: Glicko = { rating: 1500, rd: 500, vol: 0.09, games: 0 };
const MIN_RD = 45;
const MAX_RD = 500;

export interface GlickoResult {
  rating: number;
  rd: number;
  score: 0 | 0.5 | 1;
}

export function glickoUpdate(p: Glicko, results: GlickoResult[], tau = 0.75): Glicko {
  const mu = (p.rating - 1500) / SCALE;
  const phi = p.rd / SCALE;
  if (!results.length) return { ...p, rd: Math.min(MAX_RD, Math.sqrt(phi * phi + p.vol * p.vol) * SCALE) };
  const g = (ph: number) => 1 / Math.sqrt(1 + (3 * ph * ph) / (Math.PI * Math.PI));
  const opp = results.map((r) => {
    const muJ = (r.rating - 1500) / SCALE;
    const gJ = g(r.rd / SCALE);
    return { gJ, E: 1 / (1 + Math.exp(-gJ * (mu - muJ))), s: r.score };
  });
  const v = 1 / opp.reduce((a, o) => a + o.gJ * o.gJ * o.E * (1 - o.E), 0);
  const delta = v * opp.reduce((a, o) => a + o.gJ * (o.s - o.E), 0);

  // new volatility (Illinois algorithm)
  const a = Math.log(p.vol * p.vol);
  const f = (x: number) => {
    const ex = Math.exp(x);
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 100 && Math.abs(B - A) > 1e-6; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else fA /= 2;
    B = C;
    fB = fC;
  }
  const vol = Math.exp(A / 2);

  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * opp.reduce((s, o) => s + o.gJ * (o.s - o.E), 0);
  return {
    rating: muNew * SCALE + 1500,
    rd: Math.max(MIN_RD, Math.min(MAX_RD, phiNew * SCALE)),
    vol,
    games: p.games + results.length,
  };
}

/** The most one puzzle can move the rating: a new, uncertain one could otherwise lose over 1000 points on one miss. */
const MAX_STEP = 200;

/**
 * Rating change for one puzzle. `weight` below 1 takes only that part of it. A change over `MAX_STEP` is cut down the
 * same way, the certainty with it, so the next puzzles go on moving the rating as far as they need to.
 */
export function ratePuzzle(p: Glicko, puzzle: { rating: number; rd: number }, solved: boolean, weight = 1): Glicko {
  const after = glickoUpdate(p, [{ rating: puzzle.rating, rd: Math.max(puzzle.rd, 50), score: solved ? 1 : 0 }]);
  const share = weight * Math.min(1, MAX_STEP / Math.abs(after.rating - p.rating));
  const part = (from: number, to: number) => from + (to - from) * share;
  return {
    rating: part(p.rating, after.rating),
    rd: part(p.rd, after.rd),
    vol: part(p.vol, after.vol),
    games: after.games,
  };
}

/** Lichess shows a "?" until the rating settles. */
export const provisional = (g: Glicko) => g.rd > 110;
