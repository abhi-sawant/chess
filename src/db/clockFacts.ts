import { parseClocks, parseTimeControl } from '../review/clocks';
import type { Game } from './schema';

/**
 * What the Insights Time tab reads from a game's clock comments (`%clk`), summarised per side so the facts stay slim
 * and need no rebuild when usernames change. Only games with a base time (not daily) and clock comments have one.
 */
export interface SideClock {
  /** seconds left after this side's last move */
  end: number;
  /** fewest seconds left after any of this side's moves */
  min: number;
  /**
   * ply of this side's first move that left it in time trouble (under `troubleAt` seconds). A side whose clock ran out
   * was in trouble too, even when it was all one long think: then it is the ply of the move it never made.
   */
  low?: number;
  /** seconds left after this side's 10th, 20th, 30th and 40th move; null when the game ended before it */
  left: [number | null, number | null, number | null, number | null];
}

export interface ClockFact {
  /** starting time and increment, seconds */
  base: number;
  inc: number;
  w: SideClock;
  b: SideClock;
}

/** Thinking time in seconds below which a move belongs to each group; the last group has no limit. */
export const THINK_LIMITS = [3, 10, 30] as const;
/** The group (0-3) of a move that took `spent` seconds. */
export const thinkBucket = (spent: number) => THINK_LIMITS.filter((l) => spent >= l).length;

/** Seconds left under which a player is in time trouble: a tenth of the starting time, and never under 10 s. */
export const troubleAt = (base: number) => Math.max(10, base / 10);

const CHECKPOINTS = [10, 20, 30, 40];

export function clockFact(
  g: Partial<Pick<Game, 'pgn' | 'timeControl' | 'moves' | 'result' | 'termination'>>,
): ClockFact | undefined {
  if (!g.pgn || !g.timeControl || !g.moves?.length) return undefined;
  const { base, increment } = parseTimeControl(g.timeControl);
  if (!base) return undefined;
  const data = parseClocks(g.pgn, g.timeControl, g.moves.length);
  if (!data) return undefined;
  const limit = troubleAt(base);
  const flagged =
    g.termination !== 'timeout' ? undefined : g.result === '1-0' ? 'b' : g.result === '0-1' ? 'w' : undefined;
  const plies = g.moves.length;
  const side = (color: 'w' | 'b'): SideClock | undefined => {
    const s: SideClock = { end: base, min: base, left: [null, null, null, null] };
    let moves = 0;
    let seen = false;
    for (let i = color === 'w' ? 0 : 1; i < data.clocks.length; i += 2) {
      const c = data.clocks[i];
      moves++;
      if (c === undefined) continue;
      seen = true;
      s.end = c;
      s.min = Math.min(s.min, c);
      if (s.low === undefined && c < limit) s.low = i + 1;
      const k = CHECKPOINTS.indexOf(moves);
      if (k >= 0) s.left[k] = c;
    }
    if (color === flagged) s.low ??= plies + 1;
    return seen ? s : undefined;
  };
  const w = side('w');
  const b = side('b');
  return w && b ? { base, inc: increment, w, b } : undefined;
}
