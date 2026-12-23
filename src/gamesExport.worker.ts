import { gamesPgn } from './gamesExport';
import type { ReviewMethod } from './review/methods';

/** Annotating replays every game, which would freeze the page. Terminating the worker cancels it. */
export interface ExportJob {
  ids: string[];
  annotated?: ReviewMethod;
}
export type ExportMessage = { done: number } | { file: Blob } | { error: string };

const post = (m: ExportMessage) => (self as unknown as Worker).postMessage(m);

self.onmessage = ({ data }: MessageEvent<ExportJob>) => {
  gamesPgn(data.ids, { annotated: data.annotated, onProgress: (done) => post({ done }) }).then(
    (file) => post({ file }),
    (e: unknown) => post({ error: (e as Error).message }),
  );
};
