// Backup downloads, and when to suggest one. Kept out of Dexie: it is about this browser's copy, never synced.
import { useSyncExternalStore } from 'react';
import { buildBackup } from '../backup';
import { db } from '../db/schema';

export interface BackupState {
  /** when the last backup file was exported from this browser */
  exportedAt?: string;
  /** games in the library at that moment */
  games?: number;
  /** when the reminder was last dismissed */
  dismissedAt?: string;
}

const KEY = 'chess-stats:backup';
const DAY = 86_400_000;
/** An export this old is worth repeating, if games were added since; a dismissed reminder stays away as long. */
export const REMIND_DAYS = 30;

const within = (iso: string | undefined, days: number, now: number) =>
  iso !== undefined && now - Date.parse(iso) < days * DAY;

/** Suggest a backup: signed out, with games that no export holds, and not dismissed lately. */
export function needsBackup(s: BackupState, o: { games: number; signedIn: boolean; now: number }): boolean {
  if (o.signedIn || o.games === 0 || within(s.dismissedAt, REMIND_DAYS, o.now)) return false;
  if (!s.exportedAt) return true;
  return !within(s.exportedAt, REMIND_DAYS, o.now) && o.games > (s.games ?? 0);
}

function load(): BackupState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as BackupState | null;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

let state = load();
const subs = new Set<() => void>();
function save(patch: BackupState) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode: keep it for this visit only */
  }
  subs.forEach((f) => f());
}

export const dismissBackupReminder = () => save({ dismissedAt: new Date().toISOString() });

/** Builds a backup and hands it to the browser as a download. Uses no React state, so a broken page can call it. */
export async function downloadBackup(): Promise<void> {
  const games = await db.games.count();
  const url = URL.createObjectURL(await buildBackup());
  const a = document.createElement('a');
  const at = new Date().toISOString();
  a.href = url;
  a.download = `chess-stats-backup-${at.slice(0, 10)}.jsonl`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  save({ exportedAt: at, games });
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export function useBackupState(): BackupState {
  return useSyncExternalStore(subscribe, () => state);
}
