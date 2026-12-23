/** True when a write failed because the browser's storage is full. Dexie wraps the browser's own error. */
export function isStorageFull(e: unknown): boolean {
  const seen = new Set<unknown>();
  const check = (x: unknown): boolean => {
    if (typeof x !== 'object' || x === null || seen.has(x)) return false;
    seen.add(x);
    const err = x as { name?: string; inner?: unknown; cause?: unknown; failures?: unknown[] };
    if (err.name === 'QuotaExceededError') return true;
    return [err.inner, err.cause, ...(Array.isArray(err.failures) ? err.failures : [])].some(check);
  };
  return check(e);
}
