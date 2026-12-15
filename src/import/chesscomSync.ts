import { db, getUsernames } from '../db/schema';
import { fetchArchives, fetchMonth, fetchStats, monthsToFetch, normalizeUsername, type FetchOpts } from './chesscom';
import { fromApiGames, type ImportItem } from './detect';
import { rederiveAll, runImport, type ImportSummary } from './importer';

export interface SyncProgress {
  phase: 'archives' | 'months' | 'import' | 'stats';
  done: number;
  total: number;
  month?: string;
}

export interface SyncResult {
  username: string;
  archives: number; // months with games on Chess.com
  fetched: string[]; // months downloaded this time
  upToDate: boolean; // nothing needed fetching
  summary?: ImportSummary; // absent when nothing was fetched
  statsOk: boolean;
  /** Set when the sync stopped early; what was fetched before that is still imported. */
  error?: string;
}

export interface SyncOptions extends FetchOpts {
  onProgress?: (p: SyncProgress) => void;
  /** Re-download every month, not just the ones that can still have changed. */
  full?: boolean;
}

/**
 * Downloads a Chess.com player's games month by month and imports the new ones.
 * Months fetched after they ended are remembered in db.chesscomMonths and skipped next time.
 * Also stores the player's /stats response. Adds the username to Settings if it isn't there.
 */
export async function runChesscomSync(rawName: string, opts: SyncOptions = {}): Promise<SyncResult> {
  const username = normalizeUsername(rawName);
  const report = opts.onProgress ?? (() => {});

  report({ phase: 'archives', done: 0, total: 1 });
  const archives = await fetchArchives(username, opts); // throws for unknown players: nothing to import then

  // So the imported games count as yours.
  const names = await getUsernames();
  if (!names.some((u) => u.platform === 'chesscom' && u.name.toLowerCase() === username)) {
    const next = [...names, { platform: 'chesscom' as const, name: rawName.trim().replace(/^@/, '') }];
    await db.settings.put({ key: 'usernames', value: next });
    await rederiveAll(next);
  }

  const known = opts.full ? [] : await db.chesscomMonths.where('username').equals(username).toArray();
  const todo = monthsToFetch(archives, new Map(known.map((m) => [m.month, m.fetchedAt])));

  const items: ImportItem[] = [];
  const errors: string[] = [];
  const fetched: { month: string; games: number; at: string }[] = [];
  let error: string | undefined;
  for (let i = 0; i < todo.length; i++) {
    const { url, month } = todo[i];
    report({ phase: 'months', done: i, total: todo.length, month });
    try {
      const at = new Date().toISOString(); // before the request, so a game finishing mid-request isn't missed
      const games = await fetchMonth(url, opts);
      items.push(...fromApiGames(games, month, errors));
      fetched.push({ month, games: games.length, at });
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      error = `Stopped at ${month}: ${(e as Error).message} Sync again to continue from there.`;
      break;
    }
  }
  report({ phase: 'months', done: fetched.length, total: todo.length });

  let summary: ImportSummary | undefined;
  if (fetched.length) {
    summary = await runImport(
      { kind: 'chesscom-sync', items, errors },
      {
        source: `Chess.com sync: ${username}`,
        onProgress: (done, total) => report({ phase: 'import', done, total }),
      },
    );
    // Recorded only after the games are stored, so a failed import is retried next time.
    await db.chesscomMonths.bulkPut(
      fetched.map((f) => ({ id: `${username}/${f.month}`, username, month: f.month, fetchedAt: f.at, games: f.games })),
    );
  }

  let statsOk = false;
  if (!error) {
    report({ phase: 'stats', done: 0, total: 1 });
    try {
      const data = await fetchStats(username, opts);
      await db.chesscomStats.put({ username, fetchedAt: new Date().toISOString(), data });
      statsOk = true;
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      // Keep the previous stats; the games are what matter.
    }
  }

  return {
    username,
    archives: archives.length,
    fetched: fetched.map((f) => f.month),
    upToDate: todo.length === 0,
    summary,
    statsOk,
    error,
  };
}
