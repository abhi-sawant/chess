import { useSyncExternalStore } from 'react';

/** The board and its panel are side by side. Keep it equal to the `review-wide` variant in index.css. */
const query =
  typeof matchMedia === 'function'
    ? matchMedia(
        '(min-width: 860px) and (max-width: 959.98px), (min-width: 1080px), (min-width: 640px) and (max-height: 499.98px)',
      )
    : undefined;

function subscribe(onChange: () => void): () => void {
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

/** False while the board pages are stacked: the page scrolls then, so the wheel over the board belongs to it. */
export function useWide(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => query?.matches ?? true,
    () => true,
  );
}
