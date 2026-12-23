// What a game's PGN tags say, apart from normalizeGame.ts, which brings in the whole opening table: the facts and the
// account sync need only this.
import type { Game, Platform, TimeClass } from '../db/schema';
import { fingerprint } from './fingerprint';
import { tagsToIso, withRealDate } from './dates';
import { termFromHeader } from './termination';

const TAG_LINE = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;

export function parseHeaders(pgn: string): Record<string, string> {
  const h: Record<string, string> = {};
  for (const m of pgn.matchAll(TAG_LINE)) h[m[1]] = m[2].replace(/\\"/g, '"');
  return h;
}

/** The moves part of a PGN, without tags and comments in braces. */
export const moveText = (pgn: string) => pgn.replace(TAG_LINE, ' ').replace(/\{[^}]*\}/g, ' ');

type Players = { white?: { username?: string }; black?: { username?: string } };

/** The parts of a game's id that come from its tags: what the file says, so the same file always gives the same game. */
export const identity = (h: Record<string, string>, api?: Players) => ({
  white: h.White ?? api?.white?.username ?? 'White',
  black: h.Black ?? api?.black?.username ?? 'Black',
  startedAt: tagsToIso(h.UTCDate ?? h.Date, h.UTCTime ?? h.Time) ?? '',
});

const SAN = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;

/**
 * The id this PGN's game would be stored under, without replaying it (that is nearly all of an import's work).
 * undefined, or an id that no game has, when the moves are not written the way chess.js writes them.
 */
export function quickId(pgn: string, h: Record<string, string>, api?: Players): string | undefined {
  const text = moveText(pgn);
  if (/[();%]/.test(text)) return undefined; // variations and rarer comments
  const moves: string[] = [];
  for (const token of text.split(/\s+/)) {
    const san = token.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (!san || /^\$\d+$/.test(san) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(san)) continue;
    if (!SAN.test(san)) return undefined;
    moves.push(san);
  }
  const { white, black, startedAt } = identity(h, api);
  return moves.length ? fingerprint(white, black, startedAt, moves) : undefined;
}

/** "1/86400", one move per so many seconds: correspondence. Over-the-board stages ("40/7200:3600") name more moves. */
const isDaily = (tc: string) => /^1\/\d+$/.test(tc);

/** The pool a time control belongs to by its length for 40 moves, with the site's own limits. */
export function timeClassFromControl(tc: string | undefined, platform?: Platform): TimeClass {
  if (!tc || tc === '-' || tc === '?') return 'other';
  if (isDaily(tc)) return 'daily';
  let total = 0;
  let increment: number | undefined;
  for (const stage of tc.split(':')) {
    const m = /^(?:\d+\/)?(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?$/.exec(stage.trim());
    if (!m) return 'other';
    total += Number(m[1]);
    increment ??= m[2] === undefined ? undefined : Number(m[2]);
  }
  const est = total + 40 * (increment ?? 0);
  if (est < 180) return 'bullet';
  // Chess.com: 10 minutes is rapid, anything shorter blitz, and there is no classical
  if (platform === 'chesscom') return est < 600 ? 'blitz' : 'rapid';
  if (est < 480) return 'blitz';
  if (est < 1500) return 'rapid';
  return 'classical';
}

/**
 * A game with what earlier versions read wrongly put right: an impossible date, a two-stage time control filed as
 * daily, Lichess's limits used for a Chess.com PGN, an ending read from the wrong words. The same object when nothing
 * was wrong. The id is kept, so it stays one game.
 */
export function repaired(game: Game): Game {
  let g = withRealDate(game);
  const { timeControl: tc, platform, timeClass } = g;
  // only where the class is the one the old rules gave: one that came from the site stays
  const old = platform === 'chesscom' ? timeClassFromControl(tc) : tc?.includes('/') ? 'daily' : undefined;
  const right = timeClassFromControl(tc, platform);
  if (old === timeClass && right !== old && right !== 'other') g = { ...g, timeClass: right };
  if (g.termination === 'checkmate') return g;
  const tag = /^\[Termination\s+"([^"]*)"\]/m.exec(g.pgn ?? '')?.[1];
  const ending = tag && termFromHeader(tag, g.result === '1/2-1/2');
  return ending && ending !== g.termination ? { ...g, termination: ending } : g;
}
