import { runImport } from './importer';
import { runChesscomSync, type SyncProgress, type SyncResult } from './chesscomSync';

export type WorkerIn =
  | { text: string; source: string }
  | { chesscom: string; full?: boolean };
export type WorkerOut =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; summary: Awaited<ReturnType<typeof runImport>> }
  | { type: 'sync-progress'; progress: SyncProgress }
  | { type: 'sync-done'; result: SyncResult }
  | { type: 'error'; message: string };

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  try {
    if ('chesscom' in msg) {
      const result = await runChesscomSync(msg.chesscom, { full: msg.full, onProgress: (progress) => post({ type: 'sync-progress', progress }) });
      post({ type: 'sync-done', result });
      return;
    }
    const summary = await runImport(msg.text, {
      source: msg.source,
      onProgress: (done, total) => post({ type: 'progress', done, total }),
    });
    post({ type: 'done', summary });
  } catch (err) {
    post({ type: 'error', message: (err as Error).message });
  }
};
