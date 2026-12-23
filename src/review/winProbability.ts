import type { PlyAnalysis, Score } from './types';

const K = 0.00368208; // lichess' cp -> win% fit

/** White's win chance (0..100) for a score from white's perspective. */
export function winPct(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : s.mate < 0 ? 0 : 50;
  const cp = Math.max(-1000, Math.min(1000, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-K * cp)) - 1);
}

export const moverPct = (whitePct: number, color: 'w' | 'b') => (color === 'w' ? whitePct : 100 - whitePct);

export function scoreOfPly(p: PlyAnalysis): Score {
  if (p.terminalWhiteWin !== undefined) {
    return p.terminalWhiteWin === 50 ? { cp: 0 } : { mate: p.terminalWhiteWin === 100 ? 1 : -1 };
  }
  const l = p.lines[0];
  return l ? { cp: l.cp, mate: l.mate } : { cp: 0 };
}

export function whiteWinOfPly(p: PlyAnalysis): number {
  return p.terminalWhiteWin ?? winPct(scoreOfPly(p));
}

/** What the evaluation bar says once the game is over on the board. */
export const endedText = (whiteWin: number) => (whiteWin === 50 ? '½' : '#');

/** The evaluation after a move: "#" for the mate itself, which has no moves left to count. */
export const moveScoreText = (m: { san: string; scoreAfter: Score }) =>
  m.san.endsWith('#') ? '#' : formatScore(m.scoreAfter);

/** "+0.35", "-1.20", "M3", "-M2" */
export function formatScore(s: Score): string {
  if (s.mate !== undefined) return s.mate === 0 ? '0-0' : `${s.mate < 0 ? '-' : ''}M${Math.abs(s.mate)}`;
  const v = (s.cp ?? 0) / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
}
