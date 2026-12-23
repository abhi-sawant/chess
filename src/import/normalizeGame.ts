import { Chess } from 'chess.js';
import type { Game, Platform, TimeClass, Termination, UsernameEntry, MyResult } from '../db/schema';
import { detectOpening } from '../openings/detectOpening';
import { closestDate, isRealDate } from './dates';
import { fingerprint } from './fingerprint';

/** Subset of a Chess.com archive game that we use. */
export interface ApiGame {
  url?: string;
  pgn: string;
  time_class?: string;
  rules?: string;
  eco?: string;
  white?: { rating?: number; result?: string; username?: string };
  black?: { rating?: number; result?: string; username?: string };
}

export class SkipGame extends Error {}

export function parseHeaders(pgn: string): Record<string, string> {
  const h: Record<string, string> = {};
  const re = /^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pgn))) h[m[1]] = m[2].replace(/\\"/g, '"');
  return h;
}

export function timeClassFromControl(tc: string | undefined): TimeClass {
  if (!tc || tc === '-' || tc === '?') return 'other';
  if (tc.includes('/')) return 'daily'; // "1/86400" = correspondence
  const [base, inc = '0'] = tc.split('+');
  const est = Number(base) + 40 * Number(inc);
  if (!Number.isFinite(est)) return 'other';
  if (est < 180) return 'bullet';
  if (est < 480) return 'blitz';
  if (est < 1500) return 'rapid';
  return 'classical';
}

const API_TERM: Record<string, Termination> = {
  checkmated: 'checkmate',
  resigned: 'resignation',
  timeout: 'timeout',
  abandoned: 'abandoned',
  repetition: 'repetition',
  stalemate: 'stalemate',
  agreed: 'agreement',
  insufficient: 'insufficient',
  timevsinsufficient: 'insufficient',
};

function termFromHeader(text: string): Termination | undefined {
  const t = text.toLowerCase();
  if (t.includes('checkmate')) return 'checkmate';
  if (t.includes('resign')) return 'resignation';
  if (t.includes('abandon')) return 'abandoned';
  if (t.includes('time')) return 'timeout'; // "on time", "Time forfeit"
  if (t.includes('repetition')) return 'repetition';
  if (t.includes('stalemate')) return 'stalemate';
  if (t.includes('agreement') || t.includes('agreed')) return 'agreement';
  if (t.includes('insufficient')) return 'insufficient';
  return undefined;
}

function slugToName(urlOrSlug: string): string {
  const s = urlOrSlug.split('/openings/').pop() ?? urlOrSlug;
  return s
    .replace(/-?\d.*$/, '')
    .replace(/-/g, ' ')
    .trim();
}

/** The tags as ISO text, not checked against the calendar: the game's id is built from what the file says. */
function toIso(date?: string, time?: string): string | undefined {
  if (!date || !/^\d{4}\.\d{2}\.\d{2}$/.test(date)) return undefined;
  const d = date.replace(/\./g, '-');
  return `${d}T${time && /^\d{2}:\d{2}:\d{2}$/.test(time) ? time : '00:00:00'}Z`;
}

function detectPlatform(h: Record<string, string>, api?: ApiGame): Platform {
  if (api) return 'chesscom';
  const site = (h.Site ?? '').toLowerCase();
  if (site.includes('lichess')) return 'lichess';
  if (site.includes('chess.com')) return 'chesscom';
  return 'other';
}

export function normalizeGame(pgn: string, api?: ApiGame): Game {
  const h = parseHeaders(pgn);
  const variant = (h.Variant ?? '').toLowerCase();
  if ((api?.rules && api.rules !== 'chess') || (variant && variant !== 'standard' && variant !== 'chess')) {
    throw new SkipGame(`Unsupported variant (${api?.rules ?? h.Variant})`);
  }
  if (h.SetUp === '1' && h.FEN && !h.FEN.startsWith('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR')) {
    throw new SkipGame('Custom start position');
  }

  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch (e) {
    throw new SkipGame(`Could not read moves: ${(e as Error).message.split('\n')[0]}`);
  }
  const moves = chess.history();
  if (moves.length === 0) throw new SkipGame('No moves');

  // result
  let result = h.Result as Game['result'] | undefined;
  if (api?.white?.result) {
    result = api.white.result === 'win' ? '1-0' : api.black?.result === 'win' ? '0-1' : '1/2-1/2';
  }
  if (result !== '1-0' && result !== '0-1' && result !== '1/2-1/2') {
    throw new SkipGame('Game unfinished or has no result');
  }

  // termination
  let termination: Termination | undefined;
  if (moves[moves.length - 1].endsWith('#')) termination = 'checkmate';
  else if (api) {
    const key = result === '1-0' ? api.black?.result : result === '0-1' ? api.white?.result : api.white?.result;
    termination = API_TERM[key ?? ''];
  }
  termination ??= termFromHeader(h.Termination ?? '');
  if (!termination) {
    if (result !== '1/2-1/2') termination = 'resignation';
    else if (chess.isStalemate()) termination = 'stalemate';
    else if (chess.isThreefoldRepetition()) termination = 'repetition';
    else if (chess.isInsufficientMaterial()) termination = 'insufficient';
    else termination = 'agreement';
  }

  const white = h.White ?? api?.white?.username ?? 'White';
  const black = h.Black ?? api?.black?.username ?? 'Black';
  const startedAt = toIso(h.UTCDate ?? h.Date, h.UTCTime ?? h.Time) ?? '';
  const playedAt = isRealDate(startedAt) ? startedAt : (closestDate(startedAt) ?? new Date().toISOString());
  const timeControl = h.TimeControl ?? '';
  const apiClass = api?.time_class;
  const timeClass: TimeClass =
    apiClass && ['bullet', 'blitz', 'rapid', 'daily'].includes(apiClass)
      ? (apiClass as TimeClass)
      : timeControl === '-' && /correspondence/i.test(h.Event ?? '') // Lichess writes no TimeControl for these
        ? 'daily'
        : timeClassFromControl(timeControl);

  const elo = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
  const sourceRaw = api?.eco ?? h.ECOUrl ?? h.Opening;
  const platform = detectPlatform(h, api);
  const url = api?.url ?? (h.Link?.startsWith('http') ? h.Link : /^https?:/.test(h.Site ?? '') ? h.Site : undefined);

  return {
    id: fingerprint(white, black, startedAt, moves),
    platform,
    url,
    playedAt,
    timeControl,
    timeClass,
    white,
    black,
    whiteElo: api?.white?.rating ?? elo(h.WhiteElo),
    blackElo: api?.black?.rating ?? elo(h.BlackElo),
    result,
    termination,
    moves,
    pgn,
    opening: detectOpening(moves),
    sourceOpening: sourceRaw ? (sourceRaw.includes('/') ? slugToName(sourceRaw) : sourceRaw) : undefined,
  };
}

/** Fills the "my" fields from the usernames in Settings. Pure; safe to rerun. */
export function deriveMine<T extends Game>(g: T, usernames: UsernameEntry[]): T {
  const mine = new Set(usernames.filter((u) => u.platform === g.platform).map((u) => u.name.toLowerCase()));
  const w = mine.has(g.white.toLowerCase());
  const b = mine.has(g.black.toLowerCase());
  const color = w && !b ? 'white' : b && !w ? 'black' : undefined;
  if (!color) {
    return {
      ...g,
      myColor: undefined,
      myResult: undefined,
      myRating: undefined,
      oppRating: undefined,
      opponent: undefined,
    };
  }
  const myResult: MyResult =
    g.result === '1/2-1/2' ? 'draw' : (g.result === '1-0') === (color === 'white') ? 'win' : 'loss';
  return {
    ...g,
    myColor: color,
    myResult,
    myRating: color === 'white' ? g.whiteElo : g.blackElo,
    oppRating: color === 'white' ? g.blackElo : g.whiteElo,
    opponent: color === 'white' ? g.black : g.white,
  };
}
