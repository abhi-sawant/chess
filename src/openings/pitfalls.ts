import { Chess } from 'chess.js';
import { lichessJudgement, winningChances, type LichessEval } from '../review/methods/lichess';

/**
 * Common mistakes of the opening trainer. `opening-data.json` is written by `npm run opening-data`: for the book
 * positions, how often club players choose each book move (lichess opening explorer) and the popular moves that
 * Stockfish and lichess's rules call a mistake or a blunder. The script and the app share this module.
 */

/** A move this popular (share of the games at the position, and number of games) is worth judging. */
export const MIN_SHARE = 0.05;
export const MIN_GAMES = 100;
/** Refutation length in plies: odd, so it ends on the punishing side's move. */
const LINE_PLIES = 7;

/** An engine result: the eval from White's view and the best line (UCI). */
export interface PositionEval {
  score: LichessEval;
  pv: string[];
}

export interface PlayedMove {
  san: string;
  white: number;
  draws: number;
  black: number;
}

/** [san, share %, games, score % of the side that played it, 'm' | 'b', eval before, eval after, best move, refutation] */
export type PitfallRow = [string, number, number, number, 'm' | 'b', string, string, string, string];

export interface OpeningData {
  /** by EPD: the book moves with their share in %, most played first ("e5 45 c5 20") */
  played: Record<string, string>;
  /** by EPD of the position where the mistake is made */
  pitfalls: Record<string, PitfallRow[]>;
}

export interface Pitfall {
  /** position the mistake is made in */
  epd: string;
  san: string;
  /** share of club games at the position, in % */
  share: number;
  games: number;
  /** what the side that played it scored afterwards, in % (a draw is half) */
  score: number;
  cls: 'mistake' | 'blunder';
  /** White's view: "+0.3", "-2.1", "#-4" */
  before: string;
  after: string;
  best: string;
  /** the reply that punishes it and the moves after, SAN */
  line: string[];
}

export const gamesOf = (m: PlayedMove) => m.white + m.draws + m.black;

/** The moves popular enough to be judged. */
export function popularMoves(moves: readonly PlayedMove[], total: number): PlayedMove[] {
  return moves.filter((m) => gamesOf(m) >= MIN_GAMES && gamesOf(m) >= total * MIN_SHARE);
}

const chances = (e: LichessEval, white: boolean): number => {
  const w =
    e.over !== undefined
      ? e.over === 'draw'
        ? 0
        : e.over === 'w'
          ? 1
          : -1
      : e.mate !== undefined
        ? e.mate > 0
          ? 1
          : -1
        : winningChances(e.cp);
  return white ? w : -w;
};

/** After a quick search: could this still be a mistake once searched deeper? */
export const isSuspect = (before: LichessEval, after: LichessEval, white: boolean) =>
  chances(before, white) - chances(after, white) >= 0.12;

export function scoreText(e: LichessEval): string {
  if (e.over !== undefined) return e.over === 'draw' ? '0.0' : '#';
  if (e.mate !== undefined) return `#${e.mate}`;
  const p = Math.round(e.cp / 10) / 10;
  return p > 0 ? `+${p.toFixed(1)}` : p === 0 ? '0.0' : p.toFixed(1);
}

/** UCI moves as SAN; stops at the first illegal one. */
function toSans(fen: string, ucis: readonly string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of ucis) {
    try {
      out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
    } catch {
      break;
    }
  }
  return out;
}

/** The row for `move` played in `fen`, or null when lichess would not call it a mistake or a blunder. */
export function judgePitfall(
  fen: string,
  move: PlayedMove,
  total: number,
  before: PositionEval,
  after: PositionEval,
): PitfallRow | null {
  const c = new Chess(fen);
  const white = c.turn() === 'w';
  const m = c.move(move.san);
  const cls = lichessJudgement(before.score, after.score, white, m.from + m.to + (m.promotion ?? ''), before.pv[0]);
  if (cls !== 'mistake' && cls !== 'blunder') return null;
  const line = toSans(c.fen(), after.pv.slice(0, LINE_PLIES));
  if (!line.length) return null;
  if (line.length % 2 === 0) line.pop();
  const n = gamesOf(move);
  const points = (white ? move.white : move.black) + move.draws / 2;
  return [
    m.san,
    Math.round((n / total) * 100),
    n,
    Math.round((points / n) * 100),
    cls === 'blunder' ? 'b' : 'm',
    scoreText(before.score),
    scoreText(after.score),
    toSans(fen, before.pv.slice(0, 1))[0],
    line.join(' '),
  ];
}

export function toPitfall(epd: string, r: PitfallRow): Pitfall {
  return {
    epd,
    san: r[0],
    share: r[1],
    games: r[2],
    score: r[3],
    cls: r[4] === 'b' ? 'blunder' : 'mistake',
    before: r[5],
    after: r[6],
    best: r[7],
    line: r[8].split(' '),
  };
}

/** The mistake and its refutation as UCI moves. */
export function pitfallUcis(p: Pitfall): string[] {
  const c = new Chess(`${p.epd} 0 1`);
  return [p.san, ...p.line].map((san) => {
    const m = c.move(san);
    return m.from + m.to + (m.promotion ?? '');
  });
}

export const pitfallsAt = (data: OpeningData, epd: string): Pitfall[] =>
  (data.pitfalls[epd] ?? []).map((r) => toPitfall(epd, r));

/**
 * The common mistake the last moves show: made on the way here and followed by nothing but its refutation. `epds[i]` is
 * the position before `sans[i]`; `at` is the index of the mistake.
 */
export function playedPitfall(
  data: OpeningData,
  epds: readonly string[],
  sans: readonly string[],
): { p: Pitfall; at: number } | undefined {
  for (let at = sans.length - 1; at >= 0; at--) {
    const p = pitfallsAt(data, epds[at]).find((x) => x.san === sans[at]);
    if (p && sans.slice(at + 1).every((s, i) => p.line[i] === s)) return { p, at };
  }
  return undefined;
}

/** The common mistakes a line from the starting position contains, with the number of moves before each. */
export function lineMistakes(data: OpeningData, sans: readonly string[]): { ply: number; p: Pitfall }[] {
  const c = new Chess();
  const out: { ply: number; p: Pitfall }[] = [];
  sans.forEach((san, ply) => {
    const p = pitfallsAt(data, c.fen().split(' ').slice(0, 4).join(' ')).find((x) => x.san === san);
    if (p) out.push({ ply, p });
    c.move(san);
  });
  return out;
}

/** Share in % of each book move played at a position. */
export function sharesAt(data: OpeningData, epd: string): Map<string, number> {
  const out = new Map<string, number>();
  const parts = (data.played[epd] ?? '').split(' ');
  for (let i = 0; i + 1 < parts.length; i += 2) out.set(parts[i], Number(parts[i + 1]));
  return out;
}

export interface CoursePitfall extends Pitfall {
  /** moves leading to the position */
  path: string[];
}

/** Every pitfall of a course's positions from `minPly` on (earlier ones belong to every opening), most played first. */
export function coursePitfalls(
  data: OpeningData,
  positions: ReadonlyMap<string, string[]>,
  minPly: number,
): CoursePitfall[] {
  const out: CoursePitfall[] = [];
  for (const [epd, path] of positions)
    if (path.length >= minPly) for (const p of pitfallsAt(data, epd)) out.push({ ...p, path });
  return out.sort((a, b) => b.games - a.games);
}
