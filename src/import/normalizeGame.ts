import type { Game, Platform, TimeClass, Termination } from '../db/schema';
import { playedAtOf, tagsToIso } from './dates';
import { fingerprint } from './fingerprint';
import { replayPgn } from './replay';

/** Subset of a Chess.com archive game that we use. */
export interface ApiGame {
  url?: string;
  pgn: string;
  time_class?: string;
  rules?: string;
  rated?: boolean;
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

/** True for the normal start position with White to move. */
const isNormalStart = (fen: string) =>
  /^rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR(\s+w\b|\s*$)/.test(fen.trim());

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
  // with or without the SetUp tag that should come with it; some files spell the tag "Fen"
  const fen = Object.entries(h).find(([tag]) => tag.toUpperCase() === 'FEN')?.[1];
  if (fen && !isNormalStart(fen)) {
    throw new SkipGame('Custom start position');
  }

  let read: ReturnType<typeof replayPgn>;
  try {
    read = replayPgn(pgn);
  } catch (e) {
    throw new SkipGame(`Could not read moves: ${(e as Error).message.split('\n')[0]}`);
  }
  const { chess, moves, opening } = read;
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
  // for the id only: what the file says, so the same file always gives the same game
  const startedAt = tagsToIso(h.UTCDate ?? h.Date, h.UTCTime ?? h.Time) ?? '';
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
    ...playedAtOf(h),
    timeControl,
    timeClass,
    white,
    black,
    whiteElo: api?.white?.rating ?? elo(h.WhiteElo),
    blackElo: api?.black?.rating ?? elo(h.BlackElo),
    rated: api?.rated,
    result,
    termination,
    moves,
    pgn,
    opening,
    sourceOpening: sourceRaw ? (sourceRaw.includes('/') ? slugToName(sourceRaw) : sourceRaw) : undefined,
  };
}
