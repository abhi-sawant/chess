// Lichess game export client (GET /api/games/user/{username}, https://lichess.org/api#tag/Games/operation/apiGamesUser).
// Read-only, CORS "*". As of December 2026 the endpoint answers 404 to anonymous requests, so a personal API token
// (no scopes needed) is required; it is sent as a Bearer header, which makes this a CORS-preflighted request.
// The response is NDJSON, streamed: one game per line, with the full PGN in the `pgn` field (pgnInJson).
// Games come oldest first (sort=dateAsc), so a stream cut short still leaves a clean "everything up to here" cursor.

export const LICHESS_API = 'https://lichess.org/api/';

export type LichessErrorKind = 'invalid' | 'no-token' | 'auth' | 'not-found' | 'rate-limit' | 'network' | 'http';
export class LichessError extends Error {
  constructor(
    message: string,
    readonly kind: LichessErrorKind,
  ) {
    super(message);
  }
}

/** One line of the NDJSON export; only the fields the app uses. */
export interface LichessGame {
  id: string;
  /** ms since the epoch */
  createdAt: number;
  /** ms since the epoch: when the game ended */
  lastMoveAt?: number;
  pgn: string;
  speed?: string;
  rated?: boolean;
}

export interface LichessFetchOpts {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

export interface StreamOpts extends LichessFetchOpts {
  token: string;
  /** only games created at or after this time (ms) */
  since?: number;
  /** called once the server has accepted the request, before the first game */
  onOpen?: () => void;
  /** which games: `live` ones (the default) are played in one go, correspondence games can last for months */
  pool?: LichessPool;
  /** only this many games, the newest first instead of oldest first */
  max?: number;
  /** called for a line that is not a usable game */
  onBad?: (line: string) => void;
}

const RETRY_DELAYS = [2000, 6000];
const RATE_LIMIT_WAIT = 60_000; // Lichess asks clients to wait a minute after a 429
const RATE_LIMIT_RETRIES = 2;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const NETWORK_MSG = "Couldn't reach Lichess. Check your connection and try again in a minute.";
/** Standard chess only; the importer skips variants anyway, this just keeps them off the wire. */
const PERF_TYPES = { live: 'ultraBullet,bullet,blitz,rapid,classical', correspondence: 'correspondence' };
export type LichessPool = keyof typeof PERF_TYPES;

/** Lichess usernames are 2–30 letters, digits, "_" or "-", and case-insensitive. */
export function normalizeUsername(name: string): string {
  const n = name.trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(n))
    throw new LichessError(`"${name.trim()}" isn't a valid Lichess username.`, 'invalid');
  return n.toLowerCase();
}

export function gamesUrl(username: string, since?: number, pool: LichessPool = 'live', max?: number): string {
  const q = new URLSearchParams({
    sort: max ? 'dateDesc' : 'dateAsc',
    perfType: PERF_TYPES[pool],
    pgnInJson: 'true',
    clocks: 'true',
    opening: 'true',
  });
  if (since) q.set('since', String(since));
  if (max) q.set('max', String(max));
  return `${LICHESS_API}games/user/${encodeURIComponent(username)}?${q}`;
}

/** Opens the export, retrying before the first byte: network errors and 5xx after a pause, 429 after a minute. */
async function open(url: string, o: StreamOpts): Promise<Response> {
  const sleep = o.sleep ?? wait;
  const init: RequestInit = {
    signal: o.signal,
    headers: { Accept: 'application/x-ndjson', Authorization: `Bearer ${o.token}` },
  };
  let rateLimited = 0;
  for (let attempt = 0; ;) {
    let res: Response;
    try {
      res = o.fetch ? await o.fetch(url, init) : await fetch(url, init);
    } catch (e) {
      if (o.signal?.aborted) throw e;
      if (attempt < RETRY_DELAYS.length) {
        await sleep(RETRY_DELAYS[attempt++]);
        continue;
      }
      throw new LichessError(NETWORK_MSG, 'network');
    }
    if (res.ok) return res;
    if (res.status === 401)
      throw new LichessError(
        'Lichess rejected the API token. Check it on the Import page, or create a new one.',
        'auth',
      );
    // With a valid token a 404 means the account doesn't exist (or is closed).
    if (res.status === 404)
      throw new LichessError('No Lichess player with that username, or the account is closed.', 'not-found');
    if (res.status === 429) {
      if (rateLimited++ < RATE_LIMIT_RETRIES) {
        await sleep(RATE_LIMIT_WAIT);
        continue;
      }
      throw new LichessError('Lichess is limiting requests. Wait a few minutes and sync again.', 'rate-limit');
    }
    if (res.status >= 500 && attempt < RETRY_DELAYS.length) {
      await sleep(RETRY_DELAYS[attempt++]);
      continue;
    }
    throw new LichessError(`Lichess answered with an error (${res.status}).`, 'http');
  }
}

/**
 * Streams a user's games, oldest first (newest first with `max`), calling onGame for each and waiting for it, so games are not read faster than
 * they are stored. Requires a token.
 * Throws before onOpen if the request is refused; throws a "network" error if the stream breaks later
 * (the games already passed to onGame stay valid).
 */
export async function streamGames(rawName: string, o: StreamOpts, onGame: (g: LichessGame) => unknown): Promise<void> {
  if (!o.token.trim()) {
    throw new LichessError(
      'Lichess only lets you download games with a personal API token. Add one on the Import page (no scopes needed).',
      'no-token',
    );
  }
  const username = normalizeUsername(rawName);
  const res = await open(gamesUrl(username, o.since, o.pool, o.max), { ...o, token: o.token.trim() });
  o.onOpen?.();

  const line = async (text: string) => {
    if (!text.trim()) return; // keep-alive blank lines
    let g: Partial<LichessGame> | null = null;
    try {
      g = JSON.parse(text) as Partial<LichessGame>;
    } catch {
      // reported below
    }
    if (g && typeof g.id === 'string' && typeof g.pgn === 'string' && typeof g.createdAt === 'number')
      await onGame(g as LichessGame);
    else o.onBad?.(text.slice(0, 80));
  };
  /** Only the reading can fail because of the connection; an error from onGame is passed on as it is. */
  const read = async <T>(from: () => Promise<T>): Promise<T> => {
    try {
      return await from();
    } catch (e) {
      if (o.signal?.aborted) throw e;
      throw new LichessError(
        'The connection to Lichess dropped part-way. Games received so far are kept; sync again to continue.',
        'network',
      );
    }
  };

  if (!res.body) {
    for (const l of (await read(() => res.text())).split('\n')) await line(l);
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await read(() => reader.read());
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const text = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      await line(text);
    }
  }
  await line(buf + decoder.decode());
}
