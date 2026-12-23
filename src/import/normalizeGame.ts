import type { Game, Platform, TimeClass, Termination } from '../db/schema';
import { playedAtOf } from './dates';
import { fingerprint } from './fingerprint';
import { identity, moveText, parseHeaders, timeClassFromControl } from './gameTags';
import { replayPgn } from './replay';
import { termFromHeader } from './termination';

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

/** A game that is not stored: a variant or one without a result, or (`unreadable`) one that could not be read. */
export class SkipGame extends Error {
  constructor(
    message: string,
    readonly unreadable = false,
  ) {
    super(message);
  }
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
  '50move': 'fifty',
};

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

const END_RESULT = /(?:^|\s)(1-0|0-1|1\/2-1\/2)\s*$/;

export function normalizeGame(pgn: string, api?: ApiGame): Game {
  const h = parseHeaders(pgn);
  const variant = (h.Variant ?? '').toLowerCase();
  if ((api?.rules && api.rules !== 'chess') || (variant && variant !== 'standard' && variant !== 'chess')) {
    throw new SkipGame(`A variant, not standard chess (${h.Variant ?? api?.rules})`);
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
    const move = /^Invalid move in PGN: (.+)/.exec((e as Error).message)?.[1];
    throw new SkipGame(move ? `The move "${move}" is not possible there` : 'The moves could not be read', true);
  }
  const { chess, moves, opening } = read;
  if (moves.length === 0) {
    if (Object.keys(h).length) throw new SkipGame('No moves were played');
    throw new SkipGame('This is not a PGN game', true);
  }

  // result
  let result = h.Result as Game['result'] | undefined;
  if (api?.white?.result) {
    result = api.white.result === 'win' ? '1-0' : api.black?.result === 'win' ? '0-1' : '1/2-1/2';
  }
  // without a tag, the result at the end of the moves counts
  if (!result || result === ('?' as string)) result = END_RESULT.exec(moveText(pgn))?.[1] as typeof result;
  if (result !== '1-0' && result !== '0-1' && result !== '1/2-1/2') {
    throw new SkipGame('Unfinished, or it has no result');
  }

  // termination
  let termination: Termination | undefined;
  if (moves[moves.length - 1].endsWith('#')) termination = 'checkmate';
  else if (api) {
    const key = result === '1-0' ? api.black?.result : result === '0-1' ? api.white?.result : api.white?.result;
    termination = API_TERM[key ?? ''];
  }
  termination ??= termFromHeader(h.Termination ?? '', result === '1/2-1/2');
  if (!termination) {
    if (result !== '1/2-1/2') termination = 'resignation';
    else if (chess.isStalemate()) termination = 'stalemate';
    else if (chess.isThreefoldRepetition()) termination = 'repetition';
    else if (chess.isInsufficientMaterial()) termination = 'insufficient';
    else if (chess.isDrawByFiftyMoves()) termination = 'fifty';
    else termination = 'agreement';
  }

  const { white, black, startedAt } = identity(h, api);
  const platform = detectPlatform(h, api);
  const timeControl = h.TimeControl ?? '';
  const apiClass = api?.time_class;
  const timeClass: TimeClass =
    apiClass && ['bullet', 'blitz', 'rapid', 'daily'].includes(apiClass)
      ? (apiClass as TimeClass)
      : timeControl === '-' && /correspondence/i.test(h.Event ?? '') // Lichess writes no TimeControl for these
        ? 'daily'
        : timeClassFromControl(timeControl, platform);

  const elo = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : undefined);
  const sourceRaw = api?.eco ?? h.ECOUrl ?? h.Opening;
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
