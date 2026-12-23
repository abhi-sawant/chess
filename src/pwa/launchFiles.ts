// Files opened with the installed app ("Open with" in the file manager). The manifest (`file_handlers` in
// vite.config.ts) sends them to the Import page; the browser holds them until something there takes them.

/** The Launch Handler API (Chromium only, not in lib.dom). */
interface LaunchQueue {
  setConsumer(fn: (params: { files?: readonly { getFile?(): Promise<File> }[] }) => void): void;
}

/**
 * Calls `fn` with the files the app was opened with, if any. After a reload the browser can hand over the same files
 * again, so they are only offered for import, never imported at once.
 */
export function onLaunchFiles(
  fn: (files: File[]) => void,
  queue = (globalThis as { launchQueue?: LaunchQueue }).launchQueue,
) {
  queue?.setConsumer((params) => {
    void (async () => {
      // one that was moved or deleted meanwhile doesn't stop the others
      const got = await Promise.allSettled((params.files ?? []).map(async (h) => h.getFile?.()));
      const files = got.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : []));
      if (files.length) fn(files);
    })();
  });
}
