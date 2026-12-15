import { db, getUsernames } from '../db/schema';
import type { ImportItem } from './detect';
import { rederiveAll, runImport, type ImportSummary } from './importer';
import { LichessError, normalizeUsername, streamGames, type LichessFetchOpts } from './lichess';

export interface LichessProgress {
  phase: 'download' | 'import';
  done: number;
  /** unknown while downloading (Lichess doesn't say how many games the stream holds) */
  total?: number;
}

export interface LichessSyncResult {
  username: string;
  /** games received this time (before the importer drops ones already stored) */
  downloaded: number;
  upToDate: boolean;
  summary?: ImportSummary; // absent when nothing was downloaded
  /** Set when the sync stopped early; what was downloaded before that is still imported. */
  error?: string;
}

export interface LichessSyncOptions extends LichessFetchOpts {
  /** Personal API token. Lichess needs one for the game export. */
  token: string;
  onProgress?: (p: LichessProgress) => void;
  /** Download the whole history again instead of continuing from the last sync. */
  full?: boolean;
}

/**
 * Downloads a Lichess player's games and imports the new ones. The export streams oldest first, so the newest
 * `createdAt` received is a safe resume point (db.lichessSync); it only moves after the games are stored.
 * Adds the username to Settings if it isn't there.
 */
export async function runLichessSync(rawName: string, opts: LichessSyncOptions): Promise<LichessSyncResult> {
  const username = normalizeUsername(rawName);
  const report = opts.onProgress ?? (() => {});
  const prev = opts.full ? undefined : await db.lichessSync.get(username);

  const items: ImportItem[] = [];
  const errors: string[] = [];
  let newest = 0;
  let opened = false;
  let error: string | undefined;
  const startedAt = new Date().toISOString();

  report({ phase: 'download', done: 0 });
  try {
    await streamGames(
      rawName,
      {
        ...opts,
        since: prev?.since,
        onOpen: () => {
          opened = true;
        },
        onBad: (l) => errors.push(`Unreadable line from Lichess: ${l}`),
      },
      (g) => {
        items.push({ label: `https://lichess.org/${g.id}`, pgn: g.pgn });
        if (g.createdAt > newest) newest = g.createdAt;
        if (items.length % 50 === 0) report({ phase: 'download', done: items.length });
      },
    );
  } catch (e) {
    // Nothing usable yet (bad token, unknown player, no connection): there is nothing to import.
    if (opts.signal?.aborted || !opened || !(e instanceof LichessError)) throw e;
    error = e.message;
  }
  report({ phase: 'download', done: items.length });

  // So the imported games count as yours.
  const names = await getUsernames();
  if (!names.some((u) => u.platform === 'lichess' && u.name.toLowerCase() === username)) {
    const next = [...names, { platform: 'lichess' as const, name: rawName.trim().replace(/^@/, '') }];
    await db.settings.put({ key: 'usernames', value: next });
    await rederiveAll(next);
  }

  let summary: ImportSummary | undefined;
  if (items.length) {
    summary = await runImport(
      { kind: 'lichess-sync', items, errors },
      {
        source: `Lichess sync: ${username}`,
        onProgress: (done, total) => report({ phase: 'import', done, total }),
      },
    );
  }
  // Recorded only after the games are stored, so a failed import is retried next time.
  if (!error || items.length) {
    await db.lichessSync.put({
      username,
      since: items.length ? newest + 1 : (prev?.since ?? 0),
      fetchedAt: startedAt,
      games: (prev?.games ?? 0) + items.length,
    });
  }

  return { username, downloaded: items.length, upToDate: !error && items.length === 0, summary, error };
}
