// "Keep puzzles for offline use": downloads the files that training around the player's rating and the runs need. The
// download goes on while other pages are open.
import { useSyncExternalStore } from 'react';
import { BAND, type PuzzleMeta, type ShardInfo } from './codec';
import { missingFor } from './picker';
import { clearPuzzleCache, downloadShard, loadMeta, savedFiles } from './source';

/** The compressed files hold about this many bytes per puzzle. */
const BYTES = 60;
export const sizeOf = (shards: Pick<ShardInfo, 'count'>[]) => shards.reduce((n, s) => n + s.count, 0) * BYTES;
export const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1e6));

/** Runs start at the easy end. */
const LOWEST = 700;
/** ... and few get further above the player's rating than this. */
const ABOVE = 400;
/** Training stays this close to its target. */
const NEAR = 75;

/** The files to download: one for every hundred points from the first puzzles of a run on, and all bands at `target`. */
export function offlineFiles(meta: PuzzleMeta, rating: number, target: number, saved: ReadonlySet<string>) {
  const top = Math.max(rating + ABOVE, target + NEAR);
  const steps: number[] = [];
  for (let r = LOWEST; r <= top; r += 100) steps.push(r);
  const files = new Set(missingFor(meta, steps, saved));
  const bands = new Set(meta.shards.map((s) => s.band).filter((b) => Math.abs(b + BAND / 2 - target) <= NEAR));
  for (const band of bands) {
    const here = meta.shards.filter((s) => s.band === band);
    if (!here.some((s) => saved.has(s.file) || files.has(s.file))) files.add(here[0].file);
  }
  return meta.shards.filter((s) => files.has(s.file));
}

export interface OfflineState {
  /** the files on this device; undefined until they were looked up */
  saved?: ReadonlySet<string>;
  /** bytes done, out of how many */
  progress?: { done: number; of: number };
  error?: string;
}

let state: OfflineState = {};
const subs = new Set<() => void>();
let running: AbortController | undefined;

function set(patch: Partial<OfflineState>) {
  state = { ...state, ...patch };
  for (const s of [...subs]) s();
}

async function lookUp() {
  const meta = await loadMeta();
  if (meta) set({ saved: await savedFiles(meta) });
}

/** Trained on, the device gets files in other ways too: looked up again whenever a page starts showing this. */
function subscribe(fn: () => void) {
  if (!subs.size) void lookUp();
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}
export const useOffline = () => useSyncExternalStore(subscribe, () => state);

export async function downloadOffline(rating: number, target: number): Promise<void> {
  if (running) return;
  const run = new AbortController();
  running = run;
  try {
    const meta = await loadMeta();
    if (!meta) throw new Error('unreachable');
    const files = offlineFiles(meta, rating, target, await savedFiles(meta));
    const of = sizeOf(files);
    let done = 0;
    set({ progress: { done, of }, error: undefined });
    for (const s of files) {
      await downloadShard(s.file, meta, run.signal);
      done += sizeOf([s]);
      set({ progress: { done, of }, saved: new Set(state.saved).add(s.file) });
    }
  } catch (e) {
    if (!run.signal.aborted)
      set({
        error:
          (e as Error).name === 'QuotaExceededError'
            ? 'There is not enough storage space. What was downloaded is kept.'
            : 'The download stopped. Check your connection, then try again. What was downloaded is kept.',
      });
  } finally {
    running = undefined;
    set({ progress: undefined });
  }
}

/** The files that are complete stay. */
export const cancelOffline = () => running?.abort();

export async function removeOffline(): Promise<void> {
  cancelOffline();
  await clearPuzzleCache();
  set({ saved: new Set(), error: undefined });
}
