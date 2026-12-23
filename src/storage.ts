/**
 * Whether the browser keeps this site from storing anything (cookies and site data blocked). Then even reading
 * `localStorage` or `indexedDB` throws, or IndexedDB is missing.
 */
export function storageBlocked(w: Pick<Window, 'localStorage' | 'indexedDB'> = window): boolean {
  try {
    void w.localStorage.length;
    return !w.indexedDB;
  } catch {
    return true;
  }
}
