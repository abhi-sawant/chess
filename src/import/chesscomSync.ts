import { db, getUsernames } from '../db/schema';
import {
  ChesscomError,
  fetchArchives,
  fetchMonth,
  fetchStats,
  monthsToFetch,
  normalizeUsername,
  type FetchOpts,
} from './chesscom';
import { fromApiGames } from './detect';
import { openImport, type ImportSummary } from './importer';
import type { ApiGame } from './normalizeGame';
import { rederiveAll } from './rederive';

export interface SyncProgress {
  phase: 'archives' | 'months' | 'stats';
  done: number;
  total: number;
  month?: string;
  /** new games stored so far */
  added: number;
}

export interface SyncResult {
  username: string;
  archives: number; // months with games on Chess.com
  fetched: string[]; // months downloaded this time
  upToDate: boolean; // nothing needed fetching
  summary?: ImportSummary; // absent when nothing was fetched
  statsOk: boolean;
  /** Set when the sync stopped early; the months before that are imported. */
  error?: string;
  /** what stopped it was the connection */
  offline?: boolean;
}

export interface SyncOptions extends FetchOpts {
  onProgress?: (p: SyncProgress) => void;
  /** Re-download every month, not just the ones that can still have changed. */
  full?: boolean;
  /** false: these are someone else's games, so the name is not added to the user's own. */
  mine?: boolean;
}

/**
 * Downloads a Chess.com player's games, storing the new ones after each month, so stopping loses nothing.
 * Months fetched after they ended are remembered in db.chesscomMonths and skipped next time.
 * Also stores the player's /stats response. Adds the username to Settings if it isn't there, unless `mine` is false.
 */
export async function runChesscomSync(rawName: string, opts: SyncOptions = {}): Promise<SyncResult> {
  const username = normalizeUsername(rawName);
  const report = opts.onProgress ?? (() => {});

  report({ phase: 'archives', done: 0, total: 1, added: 0 });
  const archives = await fetchArchives(username, opts); // throws for unknown players: nothing to import then

  // So the imported games count as yours.
  const names = await getUsernames();
  if (opts.mine !== false && !names.some((u) => u.platform === 'chesscom' && u.name.toLowerCase() === username)) {
    const next = [...names, { platform: 'chesscom' as const, name: rawName.trim().replace(/^@/, '') }];
    await db.settings.put({ key: 'usernames', value: next });
    await rederiveAll(next);
  }

  const known = opts.full ? [] : await db.chesscomMonths.where('username').equals(username).toArray();
  const todo = monthsToFetch(archives, new Map(known.map((m) => [m.month, m.fetchedAt])));

  const session = openImport('chesscom-sync', { source: `Chess.com sync: ${username}`, skipDeleted: !opts.full });
  const fetched: string[] = [];
  let error: string | undefined;
  let offline: boolean | undefined;
  for (let i = 0; i < todo.length; i++) {
    const { url, month } = todo[i];
    report({ phase: 'months', done: i, total: todo.length, month, added: session.log.added });
    const at = new Date().toISOString(); // before the request, so a game finishing mid-request isn't missed
    let games: ApiGame[];
    try {
      games = await fetchMonth(url, opts);
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      offline = e instanceof ChesscomError && e.kind === 'network';
      error = `Stopped at ${month}: ${(e as Error).message} Sync again to continue from there.`;
      break;
    }
    const errors: string[] = [];
    await session.add(fromApiGames(games, month, errors), errors);
    // Recorded only after the games are stored, so a month cut short is fetched again next time.
    await db.chesscomMonths.put({ id: `${username}/${month}`, username, month, fetchedAt: at, games: games.length });
    fetched.push(month);
  }
  const { added } = session.log;
  report({ phase: 'months', done: fetched.length, total: todo.length, added });

  const summary = fetched.length ? await session.finish(error) : undefined;
  // The current month is asked for every time: finding nothing new in it is not worth a line in the import history.
  if (summary?.id !== undefined && !error && !summary.added && !summary.updated && !summary.failed)
    await db.imports.delete(summary.id);

  let statsOk = false;
  if (!error) {
    report({ phase: 'stats', done: 0, total: 1, added });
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
    fetched,
    upToDate: todo.length === 0,
    summary,
    statsOk,
    error,
    offline,
  };
}
