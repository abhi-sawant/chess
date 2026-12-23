// Words for screen readers that change nothing on screen: the page that opened, work that finished in the background.
// ui/Status.tsx speaks them; the last one wins.
import { useSyncExternalStore } from 'react';

let text = '';
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
const set = (next: string) => {
  text = next;
  subs.forEach((f) => f());
};

export function announce(next: string) {
  // cleared first, so that the same words twice in a row are spoken twice
  set('');
  clearTimeout(timer);
  timer = setTimeout(() => set(next), 100);
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useAnnouncement = () => useSyncExternalStore(subscribe, () => text);
