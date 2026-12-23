// The text behind Settings > Diagnostics: what helps to find a problem, and nothing about who the user is or which
// games they have. It is only made and shown; the user copies it.
import type { ChessDB } from './db/schema';
import { isIsolated } from './engine/engines';
import { isEngineCached } from './engine/fetchEngine';
import { loadPrefs } from './engine/prefs';
import { createReviewEngine, reviewPoolSize } from './engine/reviewEngine';
import { loggedErrors, withoutPersonal, type LoggedError } from './errorLog';
import type { SyncStatus } from './sync/scheduler';

export interface Diagnostics {
  version: string;
  at: string;
  browser: string;
  app: { installed: boolean; offline: boolean };
  device: { threads?: number; memoryGB?: number };
  /** bytes; `kept`: the browser promised not to clear it */
  space?: { used?: number; quota?: number; kept?: boolean };
  engine: { id: string; depth: number; mode: string; pool: number; starts: string; threads: boolean; full: boolean };
  sync: Pick<SyncStatus, 'state' | 'lastSyncedAt' | 'error'>;
  dbVersion: number;
  rows: Record<string, number>;
  errors: LoggedError[];
}

const yes = (v: boolean) => (v ? 'yes' : 'no');
const mb = (bytes?: number) => (bytes === undefined ? 'unknown' : `${(bytes / 1048576).toFixed(0)} MB`);

/** `hide`: the user's own names, which an error message may hold. */
export function diagnosticsText(d: Diagnostics, hide: string[] = []): string {
  const lines = [
    `Chess Stats ${d.version}`,
    `Time: ${d.at}`,
    `Browser: ${d.browser}`,
    `Device: ${d.device.threads ?? '?'} threads, ${d.device.memoryGB ?? '?'} GB memory`,
    `Installed: ${yes(d.app.installed)}, saved for offline: ${yes(d.app.offline)}`,
    d.space
      ? `Space used: ${mb(d.space.used)} of ${mb(d.space.quota)}, protected: ${yes(!!d.space.kept)}`
      : 'Space used: unknown',
    `Engine: ${d.engine.id}, depth ${d.engine.depth}, ${d.engine.mode} (${d.engine.pool} at once), starts: ${d.engine.starts}`,
    `Multi-thread possible: ${yes(d.engine.threads)}, Full engine downloaded: ${yes(d.engine.full)}`,
    `Sync: ${d.sync.state}${d.sync.lastSyncedAt ? `, last ${d.sync.lastSyncedAt}` : ''}${d.sync.error ? `, ${withoutPersonal(d.sync.error)}` : ''}`,
    `Database version ${d.dbVersion}, rows:`,
    ...Object.entries(d.rows).map(([t, n]) => `  ${t}: ${n}`),
    d.errors.length ? 'Last errors:' : 'Last errors: none',
    ...d.errors.flatMap((e) => [
      `  ${e.at} on ${e.page}${e.n > 1 ? ` (${e.n} times)` : ''}: ${e.text}`,
      ...e.frames.map((f) => `    ${f}`),
    ]),
  ];
  let text = lines.join('\n');
  for (const name of hide)
    if (name.length > 2)
      text = text.replace(new RegExp(`(?<!\\w)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'gi'), '<name>');
  return text;
}

const ENGINE_WAIT_MS = 15_000;

/** Starts one engine as a review would, and ends it again. */
async function tryEngine(id: ReturnType<typeof loadPrefs>['engine']): Promise<string> {
  const started = createReviewEngine(id).then((c) => {
    c.engine.terminate();
    return c.used === id ? 'yes' : `no, ${c.used} instead`;
  });
  const late = new Promise<string>((r) => setTimeout(() => r('no answer'), ENGINE_WAIT_MS));
  return Promise.race([started, late]).catch((e: unknown) => `no (${withoutPersonal(String(e))})`);
}

export async function gatherDiagnostics(db: ChessDB, sync: SyncStatus, installed: boolean): Promise<Diagnostics> {
  const prefs = loadPrefs();
  const [estimate, kept, full] = await Promise.all([
    navigator.storage?.estimate?.().catch(() => undefined),
    navigator.storage?.persisted?.().catch(() => undefined),
    isEngineCached('full').catch(() => false),
  ]);
  const counts = await Promise.all(db.tables.map(async (t) => [t.name, await t.count()] as const));
  return {
    version: __APP_VERSION__,
    at: new Date().toISOString(),
    browser: navigator.userAgent,
    app: { installed, offline: !!navigator.serviceWorker?.controller },
    device: {
      threads: navigator.hardwareConcurrency,
      memoryGB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
    },
    space: estimate && { used: estimate.usage, quota: estimate.quota, kept },
    engine: {
      id: prefs.engine,
      depth: prefs.depth,
      mode: prefs.mode,
      pool: reviewPoolSize(prefs.engine, prefs.mode),
      // the Full engine is only on this device after its download
      starts: prefs.engine === 'full' && !full ? 'not downloaded' : await tryEngine(prefs.engine),
      threads: isIsolated(),
      full,
    },
    sync: { state: sync.state, lastSyncedAt: sync.lastSyncedAt, error: sync.error },
    dbVersion: db.verno,
    rows: Object.fromEntries(counts),
    errors: loggedErrors(),
  };
}
