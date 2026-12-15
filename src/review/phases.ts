import { gameAccuracy } from './accuracy';
import type { GameReview } from './types';

export type Phase = 'opening' | 'middlegame' | 'endgame';

export interface Phases {
  /** first ply (1-based move index) of the middlegame, or null if the game never left the opening */
  middlegame: number | null;
  /** first ply of the endgame, or null */
  endgame: number | null;
}

function counts(fen: string) {
  const board = fen.split(' ')[0];
  let majorsMinors = 0;
  let queens = 0;
  for (const ch of board) {
    const t = ch.toLowerCase();
    if (t === 'n' || t === 'b' || t === 'r' || t === 'q') majorsMinors++;
    if (t === 'q') queens++;
  }
  const ranks = board.split('/');
  const backrank = (r: string, white: boolean) =>
    [...r].filter((ch) => /[a-z]/i.test(ch) && (white ? ch === ch.toUpperCase() : ch === ch.toLowerCase())).length;
  return { majorsMinors, queens, whiteBack: backrank(ranks[7], true), blackBack: backrank(ranks[0], false) };
}

/**
 * Lichess-style division. `fens[i]` is the position after i plies.
 * Middlegame: after book moves, once pieces are traded, back ranks empty out, or by move 15.
 * Endgame: six or fewer major/minor pieces left on the board.
 */
export function detectPhases(fens: string[], bookPlies: number): Phases {
  let middlegame: number | null = null;
  let endgame: number | null = null;
  for (let p = 1; p < fens.length; p++) {
    const c = counts(fens[p]);
    if (
      middlegame === null &&
      p > bookPlies &&
      (c.majorsMinors <= 10 || c.whiteBack < 4 || c.blackBack < 4 || p >= 30)
    ) {
      middlegame = p;
    }
    if (endgame === null && c.majorsMinors <= 6) {
      endgame = p;
      if (middlegame === null) middlegame = p;
      break;
    }
  }
  return { middlegame, endgame };
}

export function phaseOf(ply: number, ph: Phases): Phase {
  if (ph.endgame !== null && ply >= ph.endgame) return 'endgame';
  if (ph.middlegame !== null && ply >= ph.middlegame) return 'middlegame';
  return 'opening';
}

/** Accuracy of one side within one phase, or null if that side made no moves there. */
export function phaseAccuracy(review: GameReview, ph: Phases, phase: Phase, color: 'w' | 'b'): number | null {
  const mine = review.moves.filter((m) => m.color === color && phaseOf(m.ply, ph) === phase);
  if (mine.length === 0) return null;
  const from = mine[0].ply;
  const to = mine[mine.length - 1].ply;
  return gameAccuracy(
    mine.map((m) => m.accuracy),
    review.whiteWin.slice(from - 1, to + 1),
    0,
  );
}
