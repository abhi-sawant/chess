// Tells the sync that a stored preference changed. On its own, so the modules that own the preferences don't import
// the sync, which imports them (prefs.ts).
const subs = new Set<() => void>();

export function prefChanged() {
  for (const s of [...subs]) s();
}

export function onPrefChange(fn: () => void): () => void {
  subs.add(fn);
  return () => {
    subs.delete(fn);
  };
}
