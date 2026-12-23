import { extractFiles } from './detect';
import { importError, isPassing, onlyOne } from './importError';
import { runImport, type ImportSummary } from './importer';
import { runChesscomSync, type SyncProgress, type SyncResult } from './chesscomSync';
import { runLichessSync, type LichessProgress, type LichessSyncResult } from './lichessSync';
import { readFileText } from './readFile';

export type WorkerIn =
  | { files: File[]; source: string }
  | { text: string; source: string }
  /** `mine: false`: someone else's games, so the name doesn't join the user's own */
  | { chesscom: string; mine: boolean; full?: boolean }
  // The token travels in the message because workers can't read localStorage.
  | { lichess: string; mine: boolean; token: string; full?: boolean };
export type WorkerOut =
  | { type: 'progress'; done: number; total: number; added: number }
  | { type: 'done'; summary: ImportSummary }
  | { type: 'sync-progress'; progress: SyncProgress }
  | { type: 'sync-done'; result: SyncResult }
  | { type: 'lichess-progress'; progress: LichessProgress }
  | { type: 'lichess-done'; result: LichessSyncResult }
  /** `passing`: the site could not be reached, or another tab is importing */
  | { type: 'error'; message: string; passing?: boolean };

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);

async function run(msg: WorkerIn): Promise<void> {
  if ('chesscom' in msg) {
    const result = await runChesscomSync(msg.chesscom, {
      full: msg.full,
      mine: msg.mine,
      onProgress: (progress) => post({ type: 'sync-progress', progress }),
    });
    post({ type: 'sync-done', result });
    return;
  }
  if ('lichess' in msg) {
    const result = await runLichessSync(msg.lichess, {
      token: msg.token,
      full: msg.full,
      mine: msg.mine,
      onProgress: (progress) => post({ type: 'lichess-progress', progress }),
    });
    post({ type: 'lichess-done', result });
    return;
  }
  const input =
    'files' in msg
      ? extractFiles(
          await Promise.all(
            msg.files.map(async (f) => ({
              name: f.name,
              text: await readFileText(f),
            })),
          ),
        )
      : msg.text;
  const summary = await runImport(input, {
    source: msg.source,
    onProgress: (done, total, added) => post({ type: 'progress', done, total, added }),
  });
  post({ type: 'done', summary });
}

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  onlyOne(() => run(e.data)).catch((err: unknown) =>
    post({ type: 'error', message: importError(err), passing: isPassing(err) }),
  );
};
