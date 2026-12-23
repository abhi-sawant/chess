import { createElement, use, useSyncExternalStore, type ComponentType } from 'react';

/** The page's script could not be fetched: no connection, or a file that a newer version replaced. */
export class PageLoadError extends Error {}

const subs = new Set<() => void>();
let waiting = 0;
function count(by: 1 | -1) {
  waiting += by;
  for (const f of [...subs]) f();
}
/** clears the failed loads, one function per page */
const failed = new Set<() => void>();

/**
 * A page loaded when it is first opened. Unlike with React.lazy, a failed load can be tried again
 * (`forgetFailedPages`), and the app knows that one is running. Navigation is a transition, so the page before it stays up
 * meanwhile, with `PageProgress` over it.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  let loading: Promise<ComponentType<P>> | undefined;
  const start = () => {
    // after this render: the count is another component's state
    queueMicrotask(() => count(1));
    return load()
      .catch((e: unknown): never => {
        failed.add(() => (loading = undefined));
        throw new PageLoadError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => count(-1));
  };
  return function LazyPage(props: P) {
    return createElement(use((loading ??= start())), props);
  };
}

/** After another page was opened: a page whose script failed to load is fetched again next time. */
export function forgetFailedPages() {
  for (const clear of failed) clear();
  failed.clear();
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** True while a page's script is on its way. */
export function usePageLoading(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => waiting > 0,
    () => false,
  );
}
