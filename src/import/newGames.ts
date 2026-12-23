// "Get new games": syncs every account that was synced here before, through the one import runner. Also the check when
// the app opens and the review after a sync, both off until they are turned on in Settings.
import { useLiveQuery } from 'dexie-react-hooks';
import { useSyncExternalStore } from 'react';
import type { GameFact } from '../db/gameFacts';
import { db, getUsernames, type UsernameEntry } from '../db/schema';
import { isEngineCached } from '../engine/fetchEngine';
import { loadPrefs } from '../engine/prefs';
import { NO_FILTER } from '../gamesFilter';
import { allGameIds } from '../gamesQuery';
import { bulkReview } from '../review/bulkReview';
import { loadUi } from '../review/uiPrefs';
import { worthReview } from '../ui/reviewQueue';
import type { WorkerIn } from './import.worker';
import type { ImportSummary } from './importer';
import { importRunner, type ImportState } from './runner';

export interface NewGamesPrefs {
  /** opt-in: look for new games when the app opens (sends what a sync sends) */
  onOpen: boolean;
  /** opt-in: review the new games after a sync */
  review: boolean;
  /** when "Get new games" or the check last started (ms) */
  checkedAt: number;
}

// Of this browser only: not in the backup or the account sync, because every browser has to be asked.
const KEY = 'chess-stats:new-games';
const DEFAULTS: NewGamesPrefs = { onOpen: false, review: false, checkedAt: 0 };
export const CHECK_EVERY_MS = 30 * 60_000;
/** More than an evening of games; without it the first sync of an account would start a review of thousands. */
export const AUTO_REVIEW_MAX = 50;

export function loadNewGamesPrefs(): NewGamesPrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<NewGamesPrefs>) };
  } catch {
    return DEFAULTS;
  }
}

let shown: NewGamesPrefs | undefined;
const subs = new Set<() => void>();
export function saveNewGamesPrefs(patch: Partial<NewGamesPrefs>) {
  shown = { ...loadNewGamesPrefs(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(shown));
  } catch {
    /* full: it holds for this visit */
  }
  subs.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useNewGamesPrefs = () => useSyncExternalStore(subscribe, () => (shown ??= loadNewGamesPrefs()));

export interface SyncedAccount {
  platform: 'chesscom' | 'lichess';
  name: string;
}

/** Your own names that were synced in this browser before. `chesscom` and `lichess`: the names synced, in lowercase. */
export function syncedAccounts(usernames: UsernameEntry[], chesscom: string[], lichess: string[]): SyncedAccount[] {
  const synced = { chesscom: new Set(chesscom), lichess: new Set(lichess) };
  return usernames.flatMap(({ platform, name }) =>
    platform !== 'other' && synced[platform].has(name.toLowerCase()) ? [{ platform, name }] : [],
  );
}

async function loadAccounts(): Promise<SyncedAccount[]> {
  const [usernames, chesscom, lichess] = await Promise.all([
    getUsernames(),
    db.chesscomMonths.orderBy('username').uniqueKeys(),
    db.lichessSync.toCollection().primaryKeys(),
  ]);
  return syncedAccounts(usernames, chesscom as string[], lichess);
}
export const useSyncedAccounts = () => useLiveQuery(loadAccounts, []);

/** Lichess games can't be asked for without a token. */
export const canSync = (a: SyncedAccount, token: string) => a.platform === 'chesscom' || !!token;

export const syncJobs = (accounts: SyncedAccount[], token: string): WorkerIn[] =>
  accounts
    .filter((a) => canSync(a, token))
    .map((a) =>
      a.platform === 'chesscom' ? { chesscom: a.name, mine: true } : { lichess: a.name, mine: true, token },
    );

/** Whether the check on opening may run now. A time in the future comes from a clock that was wrong. */
export const checkDue = (p: NewGamesPrefs, online: boolean, now = Date.now()) =>
  p.onOpen && online && (now - p.checkedAt >= CHECK_EVERY_MS || p.checkedAt > now);

/** Syncs all known accounts, one after the other. `auto`: nobody asked just now, so it only speaks up for a result. */
export async function getNewGames(auto = false) {
  const { lichessToken } = loadUi();
  const accounts = await loadAccounts();
  const jobs = syncJobs(accounts, lichessToken);
  // looked at again after the wait: another tab that opened at the same time may have been faster
  if (!jobs.length || importRunner().getState().running) return;
  if (auto && !checkDue(loadNewGamesPrefs(), navigator.onLine)) return;
  saveNewGamesPrefs({ checkedAt: Date.now() });
  const left = accounts.filter((a) => !canSync(a, lichessToken)).map((a) => a.name);
  const note = left.length ? `Lichess (${left.join(', ')}) was left out: it needs an API token.` : undefined;
  importRunner().startAll(jobs, { auto, note });
}

const isSync = (s: ImportSummary) => s.kind === 'chesscom-sync' || s.kind === 'lichess-sync';

/**
 * The losses among the games a sync added that are in the To review queue, newest first. It starts from the queue, which
 * is short: this runs again after every review, and a first sync can add 50,000 games.
 */
export async function newLosses(summary: ImportSummary | undefined): Promise<string[]> {
  if (!summary?.added || !isSync(summary)) return [];
  const added = new Set(summary.addedIds);
  return (await allGameIds({ ...NO_FILTER, review: 'todo' })).filter((id) => added.has(id));
}

/** Of these new games, the ones to review without being asked: your own, newest first, up to a limit. */
export const toAutoReview = (facts: GameFact[]): string[] =>
  facts
    .filter((f) => f.myResult && !f.reviewed && worthReview(f))
    .sort((a, b) => (a.playedAt < b.playedAt ? 1 : -1))
    .slice(0, AUTO_REVIEW_MAX)
    .map((f) => f.id);

/** Queues the new games of a finished sync. Nothing starts while another tab reviews: the runner's lock sees to it. */
async function reviewNew(summary: ImportSummary) {
  const facts = await db.gameFacts.bulkGet(summary.addedIds);
  const ids = toAutoReview(facts.filter((f) => f !== undefined));
  if (!ids.length) return;
  const { engine, depth } = loadPrefs();
  // never the reason for the Full engine's large download
  const use = (await isEngineCached(engine)) ? engine : 'lite';
  await bulkReview().enqueue(ids, { engine: use, depth, mode: 'balanced' });
}

/** Calls `onDone` once for each sync that ends with new games. */
export function watchSyncs(
  runner: { getState(): ImportState; subscribe(f: () => void): unknown },
  onDone: (s: ImportSummary) => void,
) {
  let last: ImportSummary['addedIds'] | undefined;
  runner.subscribe(() => {
    const { running, summary } = runner.getState();
    if (running || !summary || summary.addedIds === last) return;
    last = summary.addedIds;
    if (summary.added && isSync(summary)) onDone(summary);
  });
}

/** Started once, with the app. */
export function startNewGames() {
  watchSyncs(importRunner(), (s) => {
    if (loadNewGamesPrefs().review) void reviewNew(s).catch(() => undefined);
  });
  // after the first page, which needs the database too
  setTimeout(() => {
    if (checkDue(loadNewGamesPrefs(), navigator.onLine)) void getNewGames(true).catch(() => undefined);
  }, 2000);
}
