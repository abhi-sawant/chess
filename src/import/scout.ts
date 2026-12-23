// Scouting: the recent public games of another player, kept in a table of their own (`db.scouts`). They never reach
// `games` or `gameFacts`, so no statistic, puzzle, backup or account sync can see them. The facts in a row are written
// from the scouted player's side: `myColor`, `myResult` and `opponent` are theirs.
import { toFact, type GameFact } from '../db/gameFacts';
import type { ChessDB, Scout } from '../db/schema';
import { ChesscomError, fetchArchives, fetchMonth, monthsToFetch, normalizeUsername } from './chesscom';
import { deriveMine } from './deriveMine';
import { LichessError, streamGames } from './lichess';
import { normalizeGame, SkipGame, type ApiGame } from './normalizeGame';

/** Enough to show what somebody plays, and quick to fetch. */
export const SCOUT_GAMES = 200;
/** Chess.com gives whole months: at most this many are asked for. */
export const SCOUT_MONTHS = 6;

export type ScoutSite = Scout['platform'];
export const scoutId = (platform: ScoutSite, name: string) => `${platform}:${name.trim().toLowerCase()}`;

export interface ScoutOptions {
  /** Lichess only gives games to someone with an API token */
  token?: string;
  onProgress?: (text: string) => void;
  signal?: AbortSignal;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
}

/** One game from the player's side; undefined for a variant, an unfinished game or one that can't be read. */
function read(platform: ScoutSite, name: string, pgn: string, api?: ApiGame): GameFact | undefined {
  try {
    const fact = toFact(deriveMine(normalizeGame(pgn, api), [{ platform, name }]));
    if (!fact.myResult) return undefined;
    delete fact.q; // for the search on Games
    return fact;
  } catch (e) {
    if (e instanceof SkipGame) return undefined;
    throw e;
  }
}

/** Lets the page draw: reading 200 games takes about a second. */
const breathe = () => new Promise<void>((r) => setTimeout(r));

async function fromChesscom(name: string, o: ScoutOptions): Promise<GameFact[]> {
  const months = monthsToFetch(await fetchArchives(name, o), new Map())
    .reverse()
    .slice(0, SCOUT_MONTHS);
  const facts: GameFact[] = [];
  for (const { url, month } of months) {
    o.onProgress?.(`Downloading ${month}…`);
    // a month lists its oldest game first
    for (const g of (await fetchMonth(url, o)).reverse()) {
      if (typeof g?.pgn !== 'string') continue;
      if (facts.length % 10 === 0) await breathe();
      o.signal?.throwIfAborted();
      const fact = read('chesscom', name, g.pgn, g);
      if (fact) facts.push(fact);
      if (facts.length >= SCOUT_GAMES) return facts;
    }
  }
  return facts;
}

async function fromLichess(name: string, o: ScoutOptions): Promise<GameFact[]> {
  const facts: GameFact[] = [];
  try {
    await streamGames(name, { ...o, token: o.token ?? '', max: SCOUT_GAMES }, async (g) => {
      if (facts.length % 10 === 0) {
        o.onProgress?.(`${facts.length} games downloaded…`);
        await breathe();
      }
      const fact = read('lichess', name, g.pgn);
      if (fact) facts.push(fact);
    });
  } catch (e) {
    // the client's own words are about a sync that goes on where it stopped
    if (e instanceof LichessError && e.kind === 'network')
      throw new LichessError("Couldn't reach Lichess. Check your connection and try again in a minute.", e.kind);
    if (e instanceof LichessError && e.kind === 'rate-limit')
      throw new LichessError('Lichess is limiting requests. Try again in a few minutes.', e.kind);
    throw e;
  }
  return facts;
}

/** Downloads a player's latest games and keeps them instead of what was there. A failure leaves that as it was. */
export async function scoutPlayer(
  db: ChessDB,
  platform: ScoutSite,
  rawName: string,
  o: ScoutOptions = {},
): Promise<Scout> {
  const name = normalizeUsername(rawName, platform === 'lichess' ? 'Lichess' : 'Chess.com');
  const facts = await (platform === 'chesscom' ? fromChesscom : fromLichess)(name, o);
  o.signal?.throwIfAborted();
  if (!facts.length)
    throw new ChesscomError(`${rawName.trim()} has no finished games of standard chess to show.`, 'not-found');
  const games = facts.sort((a, b) => (a.playedAt < b.playedAt ? 1 : -1));
  const row: Scout = {
    id: scoutId(platform, name),
    platform,
    name: games[0].account ?? name,
    fetchedAt: new Date().toISOString(),
    games,
  };
  await db.scouts.put(row);
  return row;
}
