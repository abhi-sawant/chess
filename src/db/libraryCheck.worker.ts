// Runs the library check off the page's thread: it reads every game.
import { checkLibrary, type LibraryReport } from './libraryCheck';
import { db } from './schema';

export type CheckMessage = { done: number; total: number } | { report: LibraryReport } | { error: string };

const post = (m: CheckMessage) => self.postMessage(m);

self.onmessage = () => {
  checkLibrary(db, (done, total) => post({ done, total })).then(
    (report) => post({ report }),
    (e: unknown) => post({ error: (e as Error).message }),
  );
};
