/**
 * Lichess's post-game analysis, ported from its source (lila `modules/analyse` AccuracyPercent / AccuracyCP,
 * `modules/tree` Advice, scalachess `eval.scala` WinPercent and `Divider.scala`; read December 2026).
 *
 * Everything here works on one eval per position, as lichess does: the eval of the position before a move and of the
 * position after it, each from its own search. Lichess never compares the played move with a second line.
 */

/** White-perspective eval of one position as lichess stores it. `win` marks a finished game won by that side. */
export type LichessEval =
  | { cp: number; mate?: undefined; over?: undefined }
  | { mate: number; cp?: undefined; over?: undefined }
  | { over: 'w' | 'b' | 'draw'; cp?: undefined; mate?: undefined };

const CEILING = 1000;
const MULTIPLIER = -0.00368208;

const ceil = (cp: number) => Math.max(-CEILING, Math.min(CEILING, cp));

/** Winning chances in [-1, 1] for a centipawn score (scalachess WinPercent.winningChances, not clamped to ±1000). */
export function winningChances(cp: number): number {
  return Math.max(-1, Math.min(1, 2 / (1 + Math.exp(MULTIPLIER * cp)) - 1));
}

/** Win% 0..100 from a centipawn score, clamped to ±1000 first (WinPercent.fromCentiPawns). */
export function lichessWinPct(cp: number): number {
  return 50 + 50 * winningChances(ceil(cp));
}

/**
 * White-perspective centipawns as lila's `forceAsCp` gives them, already clamped to ±1000: any mate counts as ±1000
 * whatever its distance, a finished game as ±1000 for the winner and 0 for a draw. Null when the position has no eval.
 */
export function forcedCp(e: LichessEval | null): number | null {
  if (!e) return null;
  if (e.over !== undefined) return e.over === 'draw' ? 0 : e.over === 'w' ? CEILING : -CEILING;
  if (e.mate !== undefined) return e.mate > 0 ? CEILING : -CEILING;
  return ceil(e.cp);
}

/** Accuracy of one move from the mover's win% before and after it (AccuracyPercent.fromWinPercents). */
export function lichessMoveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
  // "+1 uncertainty bonus (due to imperfect analysis)"
  return Math.max(0, Math.min(100, raw + 1));
}

/** Population standard deviation (scalalib Maths.standardDeviation). */
function stdDev(xs: number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
}

export interface LichessMoveScore {
  /** index of the move in the evaluated sequence: positions i -> i + 1 */
  index: number;
  white: boolean;
  accuracy: number;
  weight: number;
}

/**
 * Per-move accuracies and volatility weights over a run of positions (AccuracyPercent.gameAccuracy, before the means).
 * `cps[i]` is the white-perspective forced cp of position i; `whiteFirst` says who moves from position 0.
 * Moves next to a missing eval are left out, as lichess does.
 */
export function lichessMoveScores(cps: (number | null)[], whiteFirst: boolean): LichessMoveScore[] {
  const wp = cps.map((c) => (c === null ? null : lichessWinPct(c)));
  const n = wp.length;
  const size = Math.max(2, Math.min(8, Math.floor((n - 1) / 10)));
  const windows: (number | null)[][] = [];
  // the first moves all share the first window, so there is one window per move
  for (let k = 0; k < Math.min(size, n) - 2; k++) windows.push(wp.slice(0, size));
  if (n <= size) {
    if (n > 0) windows.push(wp.slice());
  } else {
    for (let s = 0; s + size <= n; s++) windows.push(wp.slice(s, s + size));
  }
  const out: LichessMoveScore[] = [];
  for (let i = 0; i + 1 < n && i < windows.length; i++) {
    const p = wp[i];
    const q = wp[i + 1];
    const win = windows[i];
    if (p === null || q === null || win.some((x) => x === null)) continue;
    const weight = Math.max(0.5, Math.min(12, stdDev(win as number[])));
    const white = (i % 2 === 0) === whiteFirst;
    const accuracy = white ? lichessMoveAccuracy(p, q) : lichessMoveAccuracy(100 - p, 100 - q);
    out.push({ index: i, white, accuracy, weight });
  }
  return out;
}

/** One side's accuracy: the mean of the volatility-weighted mean and the harmonic mean. Null without moves. */
export function lichessSideAccuracy(xs: LichessMoveScore[]): number | null {
  if (!xs.length) return null;
  const sw = xs.reduce((a, x) => a + x.weight, 0);
  if (sw === 0) return null;
  const weighted = xs.reduce((a, x) => a + x.accuracy * x.weight, 0) / sw;
  const harmonic = xs.length / xs.reduce((a, x) => a + 1 / Math.max(1, x.accuracy), 0);
  return (weighted + harmonic) / 2;
}

/** Both sides' accuracy over a run of positions, or null when either side has no scored move (lichess shows none). */
export function lichessGameAccuracy(
  cps: (number | null)[],
  whiteFirst = true,
): { white: number; black: number } | null {
  const scores = lichessMoveScores(cps, whiteFirst);
  const white = lichessSideAccuracy(scores.filter((s) => s.white));
  const black = lichessSideAccuracy(scores.filter((s) => !s.white));
  return white === null || black === null ? null : { white, black };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Move judgements (lila Advice.scala)                                                                                */

export type LichessJudgement = 'inaccuracy' | 'mistake' | 'blunder';

/** The mover's view of an eval. */
type MoverScore = { cp: number } | { mate: number } | { won: true } | { drawn: true };

function moverScore(e: LichessEval, white: boolean): MoverScore {
  if (e.over !== undefined) {
    if (e.over === 'draw') return { drawn: true };
    return (e.over === 'w') === white ? { won: true } : { mate: 0 };
  }
  if (e.mate !== undefined) return { mate: white ? e.mate : -e.mate };
  return { cp: white ? e.cp : -e.cp };
}

/**
 * The judgement lichess gives a move, or null. `played` and `best` are UCI: lichess judges a move only when it differs
 * from the engine's first choice. `before` and `after` are the evals of the positions around the move.
 */
export function lichessJudgement(
  before: LichessEval | null,
  after: LichessEval | null,
  white: boolean,
  played: string,
  best: string | undefined,
): LichessJudgement | null {
  if (!before || !after || !best || best === played) return null;
  const prev = moverScore(before, white);
  const next = moverScore(after, white);
  const cpOf = (s: MoverScore) => ('cp' in s ? s.cp : 'drawn' in s ? 0 : undefined);
  const prevCp = cpOf(prev);
  const nextCp = cpOf(next);
  // CpAdvice: both sides of the move are centipawn scores (a drawn finish counts as 0)
  if (prevCp !== undefined && nextCp !== undefined) {
    const loss = winningChances(prevCp) - winningChances(nextCp);
    if (loss >= 0.3) return 'blunder';
    if (loss >= 0.2) return 'mistake';
    if (loss >= 0.1) return 'inaccuracy';
    return null;
  }
  // MateAdvice
  const prevMate = 'mate' in prev ? prev.mate : undefined;
  const nextMate = 'mate' in next ? next.mate : undefined;
  const created = prevCp !== undefined && nextMate !== undefined && nextMate < 0;
  const lost =
    prevMate !== undefined && prevMate > 0 && (nextCp !== undefined || (nextMate !== undefined && nextMate <= 0));
  if (created) {
    const c = prevCp;
    return c < -999 ? 'inaccuracy' : c < -700 ? 'mistake' : 'blunder';
  }
  if (lost) {
    const c = nextCp ?? 0;
    return c > 999 ? 'inaccuracy' : c > 700 ? 'mistake' : 'blunder';
  }
  return null;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* ACPL (AccuracyCP.scala)                                                                                            */

/** Average centipawn loss of one side: own moves only, cp forced and clamped to ±1000, gains count as 0. */
export function lichessAcpl(cps: (number | null)[], white: boolean, whiteFirst = true): number | null {
  const losses: number[] = [];
  for (let i = 0; i + 1 < cps.length; i++) {
    const moverWhite = (i % 2 === 0) === whiteFirst;
    if (moverWhite !== white) continue;
    const a = cps[i];
    const b = cps[i + 1];
    if (a === null || b === null) continue;
    losses.push(Math.max(0, (b - a) * (white ? -1 : 1)));
  }
  if (!losses.length) return null;
  return Math.round(losses.reduce((x, y) => x + y, 0) / losses.length);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Game phases (scalachess Divider.scala)                                                                             */

/** Pieces of one position: 64 squares, index 0 = a1, values from the FEN board ('' for empty). */
function squares(fen: string): string[] {
  const out: string[] = new Array<string>(64).fill('');
  const ranks = fen.split(' ')[0].split('/');
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of ranks[r]) {
      if (ch >= '1' && ch <= '8') file += Number(ch);
      else out[(7 - r) * 8 + file++] = ch;
    }
  }
  return out;
}

const isWhite = (p: string) => p !== '' && p === p.toUpperCase();

function majorsAndMinors(sq: string[]): number {
  return sq.filter((p) => p !== '' && !'kKpP'.includes(p)).length;
}

function backrankSparse(sq: string[]): boolean {
  let white = 0;
  let black = 0;
  for (let f = 0; f < 8; f++) {
    if (isWhite(sq[f])) white++;
    const b = sq[56 + f];
    if (b !== '' && !isWhite(b)) black++;
  }
  return white < 4 || black < 4;
}

function regionScore(y: number, w: number, b: number): number {
  switch (w) {
    case 0:
      if (b === 1) return 1 + y;
      if (b === 2) return y < 6 ? 2 + (6 - y) : 0;
      if (b === 3 || b === 4) return y < 7 ? 3 + (7 - y) : 0;
      return 0;
    case 1:
      if (b === 0) return 1 + (8 - y);
      if (b === 1) return 5 + Math.abs(4 - y);
      if (b === 2) return 4 + (7 - y);
      if (b === 3) return 5 + (7 - y);
      return 0;
    case 2:
      if (b === 0) return y > 2 ? 2 + (y - 2) : 0;
      if (b === 1) return 4 + (y - 1);
      if (b === 2) return 7;
      return 0;
    case 3:
      if (b === 0) return y > 1 ? 3 + (y - 1) : 0;
      if (b === 1) return 5 + (y - 1);
      return 0;
    case 4:
      return b === 0 && y > 1 ? 3 + (y - 1) : 0;
    default:
      return 0;
  }
}

function mixedness(sq: string[]): number {
  let total = 0;
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      let w = 0;
      let b = 0;
      for (const s of [y * 8 + x, y * 8 + x + 1, (y + 1) * 8 + x, (y + 1) * 8 + x + 1]) {
        if (sq[s] === '') continue;
        if (isWhite(sq[s])) w++;
        else b++;
      }
      total += regionScore(y + 1, w, b);
    }
  }
  return total;
}

/** Plies where the middlegame and endgame start (lichess Divider). `fens[i]` is the position after i plies. */
export function lichessDivision(fens: string[]): { middle: number | null; end: number | null } {
  const boards = fens.map(squares);
  const mid = boards.findIndex((b) => majorsAndMinors(b) <= 10 || backrankSparse(b) || mixedness(b) > 150);
  if (mid < 0) return { middle: null, end: null };
  const endIdx = boards.findIndex((b) => majorsAndMinors(b) <= 6);
  const end = endIdx < 0 ? null : endIdx;
  return { middle: end === null || mid < end ? mid : null, end };
}

export type LichessPhase = 'opening' | 'middlegame' | 'endgame';

/**
 * Accuracy per phase (AccuracyPercent.phaseAccuracies): the same weighted + harmonic method, run on the positions of
 * the phase plus the one just before it. Nothing at all when the game has no middlegame.
 */
export function lichessPhaseAccuracies(
  cps: (number | null)[],
  division: { middle: number | null; end: number | null },
): Partial<Record<LichessPhase, { white: number; black: number }>> {
  const { middle, end } = division;
  if (middle === null) return {};
  const phaseOf = (ply: number): LichessPhase =>
    ply < middle ? 'opening' : end !== null && end <= ply ? 'endgame' : 'middlegame';
  const out: Partial<Record<LichessPhase, { white: number; black: number }>> = {};
  for (const phase of ['opening', 'middlegame', 'endgame'] as const) {
    const plies = cps.map((_, i) => i).filter((i) => phaseOf(i) === phase || phaseOf(i + 1) === phase);
    if (!plies.length) continue;
    const acc = lichessGameAccuracy(
      plies.map((i) => cps[i]),
      plies[0] % 2 === 0,
    );
    if (acc) out[phase] = acc;
  }
  return out;
}
