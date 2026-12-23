// Size and time estimates for a new browser's first download (ui/FirstSyncDialog.tsx). Pure, so they are testable.
import type { Usage } from './api';
import type { SyncProgress } from './engine';

/** Mirrors the server's pull pages: at most 1000 items (engine.ts, which starts smaller) or ~4 MB of stored data (backend Sync::PULL_BYTES). */
const PAGE_ITEMS = 500;
const PAGE_BYTES = 4 * 1024 * 1024;
/** Per-page round trip and server query, and per-item gunzip + IndexedDB write. Measured roughly on a laptop. */
const SEC_PER_PAGE = 0.5;
const SEC_PER_ITEM = 0.0015;
/** Used when the browser does not report a connection speed (Chrome caps its own estimate at 10). */
const DEFAULT_MBPS = 10;

export const itemCount = (u: Usage) => Object.values(u.kinds).reduce<number>((a, n) => a + (n ?? 0), 0);

/** Data travels as base64, a third larger than what is stored. */
export const downloadChars = (u: Usage) => Math.round((u.bytes * 4) / 3);

export function connectionMbps(): number {
  const d = (globalThis.navigator as { connection?: { downlink?: number } } | undefined)?.connection?.downlink;
  return d && d > 0 ? Math.max(1, d) : DEFAULT_MBPS;
}

/** Seconds a full download should take, before it starts. */
export function estimateSeconds(u: Usage, mbps = connectionMbps()): number {
  const items = itemCount(u);
  const pages = Math.max(1, Math.ceil(items / PAGE_ITEMS), Math.ceil(u.bytes / PAGE_BYTES));
  return (downloadChars(u) * 8) / (mbps * 1e6) + pages * SEC_PER_PAGE + items * SEC_PER_ITEM;
}

/** Share of the download done, by data rather than item count (a review weighs about six games). */
export function downloadFraction(u: Usage, p?: SyncProgress): number {
  if (!p) return 0;
  if (p.phase === 'push') return 1;
  const total = downloadChars(u);
  if (total > 0 && p.chars !== undefined) return Math.min(1, p.chars / total);
  return p.total ? Math.min(1, p.done / p.total) : 0;
}

/**
 * Seconds left: the up-front estimate scaled by progress until a few seconds of real data exist, then the
 * measured rate (which already includes this device's write speed). `from`: chars that were here before these
 * `elapsedMs`, from a download that was interrupted.
 */
export function remainingSeconds(
  u: Usage,
  p: SyncProgress | undefined,
  elapsedMs: number,
  mbps = connectionMbps(),
  from = 0,
): number {
  const f = downloadFraction(u, p);
  const f0 = Math.min(1, from / Math.max(1, downloadChars(u)));
  const est = estimateSeconds(u, mbps) * (1 - f0);
  if (f <= f0 || elapsedMs < 3000) return Math.max(0, est - elapsedMs / 1000);
  return Math.max(0, ((elapsedMs / 1000) * (1 - f)) / (f - f0));
}

/** "a few seconds", "about 40 s", "about 2 min", "about 1 h 10 min". */
export function formatDuration(sec: number): string {
  if (sec < 10) return 'a few seconds';
  if (sec < 60) return `about ${Math.round(sec / 5) * 5} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `about ${min} min`;
  return `about ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

export function formatSize(bytes: number): string {
  const mb = bytes / 1048576;
  return mb < 1 ? 'under 1 MB' : `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}
