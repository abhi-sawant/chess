import { Chess } from 'chess.js';
import type { PvLine } from '../engine/parse';
import type { BoardArrow } from './Board';
import { isOnlyGoodMove, THRESHOLDS } from './classify';
import { moverPct, winPct } from './winProbability';

/**
 * What each engine arrow colour means. Every engine arrow on a board takes its colour from here. The colours are tokens
 * in styles.css, so the colour-blind safe palette can replace them.
 */
export const ARROW = {
  /** the engine's best move */
  best: 'var(--arrow-best)',
  /** the best move when it is the only good one (same test as the Great badge) or the only legal one */
  only: 'var(--arrow-only)',
  /** another move nearly as good; thinner the more it gives up */
  alternative: 'var(--arrow-alternative)',
  threat: 'var(--arrow-threat)',
  /** not the engine's: the next book move in the opening trainer */
  book: 'var(--arrow-book)',
};

/** Squares marked for an answer: a wrong move taken back, the right one or a hint at it. */
export const MARK = { wrong: 'var(--mark-wrong)', right: 'var(--mark-right)' };

/** Shallower results change too fast to draw. */
const MIN_DEPTH = 8;

type Line = Pick<PvLine, 'pv' | 'cp' | 'mate'>;

const arrow = (uci: string, rest: Omit<BoardArrow, 'from' | 'to'>): BoardArrow => ({
  from: uci.slice(0, 2),
  to: uci.slice(2, 4),
  ...rest,
});

/** Best line first, then the others with how much win% (for the side to move) each gives up. */
function rank(fen: string, lines: Line[]) {
  const color = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const best = lines[0];
  const winBest = moverPct(winPct(best), color);
  // between two depths the engine can briefly report the same move at two ranks
  const others = lines
    .slice(1)
    .filter((l) => l.pv[0] && l.pv[0] !== best.pv[0])
    .map((l) => ({ uci: l.pv[0], win: moverPct(winPct(l), color) }));
  return { winBest, others };
}

function onlyLegalMove(fen: string): boolean {
  try {
    return new Chess(fen).moves().length === 1;
  } catch {
    return false;
  }
}

/** Green for a best move, blue when nothing else holds. `lines` are the engine lines of `fen`, best first. */
export function bestMoveColor(fen: string, lines: Line[]): string {
  if (!lines[0]) return ARROW.best;
  const { winBest, others } = rank(fen, lines);
  const only = others.length ? isOnlyGoodMove(winBest, Math.max(...others.map((o) => o.win))) : onlyLegalMove(fen);
  return only ? ARROW.only : ARROW.best;
}

/**
 * Arrows for live engine lines: the best move, then the alternatives that are close to it. `max` limits how many
 * lines are drawn; the colour of the best move still looks at all of them. With `threat`, `fen` is the null-move
 * position and every arrow is red.
 */
export function engineArrows(
  fen: string,
  lines: PvLine[],
  { max = lines.length, threat = false }: { max?: number; threat?: boolean } = {},
): BoardArrow[] {
  const best = lines[0];
  if (!best?.pv[0] || best.depth < MIN_DEPTH) return [];
  const { winBest, others } = rank(fen, lines);
  const close = others
    .slice(0, max - 1)
    .map((o) => ({ ...o, loss: Math.max(0, winBest - o.win) }))
    .filter((o) => o.loss < THRESHOLDS.inaccuracy);
  return [
    // the best move goes last, so it is drawn on top
    ...close.reverse().map((o) =>
      arrow(o.uci, {
        color: threat ? ARROW.threat : ARROW.alternative,
        width: Math.round(12 - (o.loss / THRESHOLDS.inaccuracy) * 7),
        opacity: 0.5,
      }),
    ),
    arrow(best.pv[0], { color: threat ? ARROW.threat : bestMoveColor(fen, lines), opacity: 0.8 }),
  ];
}
