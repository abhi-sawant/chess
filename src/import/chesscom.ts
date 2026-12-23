// Chess.com Published-Data API client (https://www.chess.com/news/view/published-data-api).
// Read-only, no auth, CORS "*". Requests go one at a time: Chess.com does not rate-limit serial
// requests but may answer 429 to parallel ones. No custom headers are sent, so there is no CORS
// preflight (which is also why we can't send If-None-Match; the browser's HTTP cache still revalidates).
import type { ApiGame } from './normalizeGame';

export const CHESSCOM_API = 'https://api.chess.com/pub/player/';

export type ChesscomErrorKind = 'not-found' | 'network' | 'rate-limit' | 'http' | 'invalid';
export class ChesscomError extends Error {
  constructor(
    message: string,
    readonly kind: ChesscomErrorKind,
  ) {
    super(message);
  }
}

export interface StatsMode {
  last?: { rating: number; date: number; rd?: number };
  best?: { rating: number; date: number; game?: string };
  record?: { win: number; loss: number; draw: number; time_per_move?: number; timeout_percent?: number };
}
/** The fields of GET /pub/player/{user}/stats that the app shows. */
export interface ChesscomStats {
  chess_rapid?: StatsMode;
  chess_blitz?: StatsMode;
  chess_bullet?: StatsMode;
  chess_daily?: StatsMode;
  chess960_daily?: StatsMode;
  tactics?: { highest?: { rating: number; date: number }; lowest?: { rating: number; date: number } };
  puzzle_rush?: { best?: { total_attempts: number; score: number } };
  fide?: number;
}

export interface FetchOpts {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

const RETRY_DELAYS = [2000, 6000];
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const NETWORK_MSG =
  "Couldn't reach Chess.com. Check your connection and try again in a minute (Chess.com may be limiting requests).";

/** Chess.com usernames are 3–25 letters, digits, "_" or "-". */
export function normalizeUsername(name: string, site = 'Chess.com'): string {
  const n = name.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(n))
    throw new ChesscomError(`"${name.trim()}" isn't a valid ${site} username.`, 'invalid');
  return n.toLowerCase();
}

async function getJson<T>(url: string, o: FetchOpts): Promise<T> {
  const sleep = o.sleep ?? wait;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = o.fetch ? await o.fetch(url, { signal: o.signal }) : await fetch(url, { signal: o.signal });
    } catch (e) {
      // A blocked or rate-limited response without CORS headers also lands here, with no status.
      if (o.signal?.aborted) throw e;
      if (attempt < RETRY_DELAYS.length) {
        await sleep(RETRY_DELAYS[attempt]);
        continue;
      }
      throw new ChesscomError(NETWORK_MSG, 'network');
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404 || res.status === 410) throw new ChesscomError('not found', 'not-found');
    if ((res.status === 429 || res.status >= 500) && attempt < RETRY_DELAYS.length) {
      await sleep(RETRY_DELAYS[attempt]);
      continue;
    }
    throw new ChesscomError(
      res.status === 429 ? NETWORK_MSG : `Chess.com answered with an error (${res.status}).`,
      res.status === 429 ? 'rate-limit' : 'http',
    );
  }
}

/** "https://…/games/2023/05" → "2023/05" */
export function archiveMonth(url: string): string | undefined {
  return /\/games\/(\d{4})\/(\d{2})\/?$/.exec(url)?.slice(1, 3).join('/');
}

/** A month can still gain games until it has ended; allow two hours for late archiving. */
export function monthClosedAt(month: string): number {
  const [y, m] = month.split('/').map(Number);
  return Date.UTC(y, m, 1) + 2 * 3_600_000; // Date.UTC months are 0-based, so this is the 1st of the next month
}

/** Archives still to fetch: never fetched, or last fetched before the month was over. Oldest first. */
export function monthsToFetch(archives: string[], fetchedAt: Map<string, string>): { url: string; month: string }[] {
  return archives
    .map((url) => ({ url, month: archiveMonth(url) }))
    .filter((a): a is { url: string; month: string } => !!a.month)
    .filter((a) => {
      const at = fetchedAt.get(a.month);
      return !at || Date.parse(at) < monthClosedAt(a.month);
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

export async function fetchArchives(username: string, o: FetchOpts = {}): Promise<string[]> {
  try {
    const r = await getJson<{ archives?: string[] }>(
      `${CHESSCOM_API}${encodeURIComponent(username)}/games/archives`,
      o,
    );
    return Array.isArray(r.archives) ? r.archives : [];
  } catch (e) {
    if (e instanceof ChesscomError && e.kind === 'not-found')
      throw new ChesscomError(`No Chess.com player named "${username}".`, 'not-found');
    throw e;
  }
}

export async function fetchMonth(url: string, o: FetchOpts = {}): Promise<ApiGame[]> {
  const r = await getJson<{ games?: ApiGame[] }>(url, o);
  return Array.isArray(r.games) ? r.games : [];
}

export async function fetchStats(username: string, o: FetchOpts = {}): Promise<ChesscomStats> {
  return getJson<ChesscomStats>(`${CHESSCOM_API}${encodeURIComponent(username)}/stats`, o);
}
