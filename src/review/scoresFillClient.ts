import Dexie from 'dexie';

/** Wait this long after reviews change (a sync pull, a bulk run) before looking for ones to score. */
const AFTER_CHANGE_MS = 10_000;
const WATCHED = /\/reviews\//;

let started = false;

/**
 * Keeps every saved review scored by all three methods: on start, and after reviews change, a worker scores the
 * ones without scores (reviews saved by an older version, or synced from a device running one). Singleton.
 */
export function startScoresFill() {
  if (started || typeof Worker === 'undefined') return;
  started = true;
  let worker: Worker | null = null;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    timer = null;
    if (running) {
      again = true;
      return;
    }
    running = true;
    worker ??= new Worker(new URL('./scores.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = () => {
      running = false;
      if (again) {
        again = false;
        schedule(AFTER_CHANGE_MS);
      }
    };
    worker.onerror = () => {
      // a crashed worker is not reused; the next change (or a change made meanwhile) starts a new one
      worker?.terminate();
      worker = null;
      running = false;
      if (again) {
        again = false;
        schedule(AFTER_CHANGE_MS);
      }
    };
    worker.postMessage('fill');
  };
  const schedule = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, ms);
  };

  Dexie.on('storagemutated', (parts) => {
    if (Object.keys(parts).some((k) => WATCHED.test(k))) schedule(AFTER_CHANGE_MS);
  });
  schedule(3000);
}
