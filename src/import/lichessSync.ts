import { db, getUsernames } from '../db/schema';
import type { ImportItem } from './detect';
import { openImport, type ImportSummary } from './importer';
import { LichessError, normalizeUsername, streamGames, type LichessFetchOpts, type LichessPool } from './lichess';
import { rederiveAll } from './rederive';

export interface LichessProgress {
  /** games received; Lichess doesn't say how many the stream holds */
  done: number;
  /** new games stored so far */
  added: number;
}

export interface LichessSyncResult {
  username: string;
  /** games received this time that earlier syncs had not */
  downloaded: number;
  upToDate: boolean;
  summary?: ImportSummary; // absent when nothing was downloaded
  /** Set when the sync stopped early; what was downloaded before that is still imported. */
  error?: string;
  /** what stopped it was the connection */
  offline?: boolean;
}

export interface LichessSyncOptions extends LichessFetchOpts {
  /** Personal API token. Lichess needs one for the game export. */
  token: string;
  onProgress?: (p: LichessProgress) => void;
  /** Download the whole history again instead of continuing from the last sync. */
  full?: boolean;
  /** false: these are someone else's games, so the name is not added to the user's own. */
  mine?: boolean;
}

/** Games stored at a time, each time moving the resume point. */
const BATCH = 200;
/**
 * A correspondence game appears in the export once it ends, but under its start date, which can be months back. So every
 * sync asks for them from this long before the last one; games already stored are recognised.
 */
export const CORRESPONDENCE_OVERLAP = 12 * 7 * 86_400_000;

/**
 * Downloads a Lichess player's games and imports the new ones. The export streams oldest first, so the newest
 * `createdAt` stored is a safe resume point (db.lichessSync); it moves after every batch, so stopping loses nothing.
 * Correspondence games are asked for separately (see CORRESPONDENCE_OVERLAP).
 * Adds the username to Settings if it isn't there, unless `mine` is false.
 */
export async function runLichessSync(rawName: string, opts: LichessSyncOptions): Promise<LichessSyncResult> {
  const username = normalizeUsername(rawName);
  const prev = opts.full ? undefined : await db.lichessSync.get(username);
  const started = Date.now();
  const session = openImport('lichess-sync', { source: `Lichess sync: ${username}`, skipDeleted: !opts.full });

  let received = 0;
  let known = 0; // of those, correspondence games that an earlier sync had received too
  let badLines = 0;
  let since = prev?.since ?? 0;
  let correspondence = prev?.correspondence;
  let error: string | undefined;
  let offline: boolean | undefined;
  const report = () => opts.onProgress?.({ done: received, added: session.log.added });
  const save = () =>
    db.lichessSync.put({
      username,
      since,
      correspondence,
      fetchedAt: new Date(started).toISOString(),
      games: (prev?.games ?? 0) + received - known,
    });

  /** So the imported games count as yours. Only once Lichess has accepted the name. */
  const addName = async () => {
    const names = await getUsernames();
    if (opts.mine === false || names.some((u) => u.platform === 'lichess' && u.name.toLowerCase() === username)) return;
    const next = [...names, { platform: 'lichess' as const, name: rawName.trim().replace(/^@/, '') }];
    await db.settings.put({ key: 'usernames', value: next });
    await rederiveAll(next);
  };

  /** Streams and stores one pool. Returns false when it was cut short. */
  const run = async (pool: LichessPool, from: number | undefined): Promise<boolean> => {
    let items: ImportItem[] = [];
    let errors: string[] = [];
    let newest = 0;
    let opened = false;
    const flush = async () => {
      if (!items.length && !errors.length) return;
      if (pool === 'live') await addName();
      const before = session.log.added;
      const count = items.length;
      await session.add(items, errors);
      items = [];
      errors = [];
      if (pool === 'live') since = Math.max(since, newest && newest + 1);
      else {
        if (prev) known += count - (session.log.added - before); // a game deleted here was received before too
        correspondence = Math.max(correspondence ?? 0, newest);
      }
      // Recorded only after the games are stored, so a failed import is retried next time.
      await save();
      report();
    };
    try {
      await streamGames(
        rawName,
        {
          ...opts,
          pool,
          since: from,
          onOpen: () => {
            opened = true;
          },
          onBad: (l) => {
            badLines++;
            errors.push(`Unreadable line from Lichess: ${l}`);
          },
        },
        async (g) => {
          // only a correspondence game can end after a newer one, so only there does the end matter
          const ended = g.speed === 'correspondence' && g.lastMoveAt ? new Date(g.lastMoveAt).toISOString() : undefined;
          items.push({ label: `https://lichess.org/${g.id}`, pgn: g.pgn, rated: g.rated, endedAt: ended });
          if (g.createdAt > newest) newest = g.createdAt;
          if (++received % 50 === 0) report();
          if (items.length >= BATCH) await flush();
        },
      );
    } catch (e) {
      // Refused at once (bad token, unknown player, no connection): there is nothing to keep.
      if (opts.signal?.aborted || !(e instanceof LichessError) || (!opened && pool === 'live')) throw e;
      error = e.message;
      offline = e.kind === 'network';
    }
    await flush();
    return !error;
  };

  report();
  if (await run('live', prev?.since)) {
    await addName();
    // The first time from the beginning, which also finds the games that earlier versions missed.
    if (await run('correspondence', correspondence && Math.max(1, correspondence - CORRESPONDENCE_OVERLAP)))
      correspondence = started;
    await save();
  }

  const downloaded = received - known;
  // A sync that only saw the overlap again is not worth a line in the import history.
  const idle = !downloaded && !badLines;
  if (idle && session.log.id !== undefined) await db.imports.delete(session.log.id);
  const summary = idle ? undefined : await session.finish(error);
  return { username, downloaded, upToDate: !error && !downloaded, summary, error, offline };
}
