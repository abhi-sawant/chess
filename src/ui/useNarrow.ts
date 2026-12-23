import { useSyncExternalStore } from 'react';

/** The width at which the sidebar becomes a drawer. Keep it equal to the `max-[960px]` classes in App.tsx and Sidebar.tsx, which leave
 * out 960 itself. */
const query = typeof matchMedia === 'function' ? matchMedia('(max-width: 959.98px)') : undefined;

function subscribe(onChange: () => void): () => void {
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

/** True while the sidebar is a drawer, so search and the status indicators belong in the top bar. */
export function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => query?.matches ?? false,
    () => false,
  );
}
