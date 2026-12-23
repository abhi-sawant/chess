// The import workers of this tab, so that deleting the library can stop a running import or sync first.
const running = new Set<Worker>();

export function newImportWorker(): Worker {
  const worker = new Worker(new URL('./import.worker.ts', import.meta.url), { type: 'module' });
  running.add(worker);
  return worker;
}

export function endImportWorker(worker: Worker) {
  worker.terminate();
  running.delete(worker);
}

export const importRunning = () => running.size > 0;
export const stopImports = () => [...running].forEach(endImportWorker);
