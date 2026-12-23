import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const STORE = 'chess-stats:scroll';
const MAX = 60;
/** how long a page may take to grow back to the height it had */
const WAIT_MS = 5000;
/** how long the position is held once reached: parts above it can still load and push the page down */
const HOLD_MS = 1000;

/** Where each history entry was scrolled to, oldest first. */
export type Scrolls = Map<string, number>;

/** The router calls the first entry of every visit "default", so the path tells those apart. */
export const entryKey = (key: string, pathname: string) => (key === 'default' ? `default ${pathname}` : key);

export function remember(scrolls: Scrolls, key: string, y: number) {
  scrolls.delete(key);
  scrolls.set(key, Math.round(y));
  for (const old of scrolls.keys()) {
    if (scrolls.size <= MAX) break;
    scrolls.delete(old);
  }
}

export function readScrolls(raw: string | null): Scrolls {
  try {
    const rows = JSON.parse(raw ?? '[]') as unknown;
    if (!Array.isArray(rows)) return new Map();
    return new Map(
      rows.filter((r): r is [string, number] => Array.isArray(r) && typeof r[0] === 'string' && Number.isFinite(r[1])),
    );
  } catch {
    return new Map();
  }
}

/** Only a reload, or coming back from another site, continues the visit whose positions are in sessionStorage. */
function savedScrolls(): Scrolls {
  try {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (nav?.type === 'reload' || nav?.type === 'back_forward') return readScrolls(sessionStorage.getItem(STORE));
  } catch {
    /* storage blocked */
  }
  return new Map();
}

let scrolls: Scrolls | undefined;
/** stops a restore in progress, and where it is going */
let stop: (() => void) | undefined;
let target = 0;
/** the open history entry got its old position back */
let returned = false;
/** Whether Back, Forward or a reload put the page where it was, so that it should not go to its #fragment. */
export const returnedToPlace = () => returned;

/** Scrolls to `y` as soon as the page is tall enough. The user's own scrolling ends the attempt. */
function restore(y: number) {
  stop?.();
  target = y;
  const until = performance.now() + WAIT_MS;
  let hold: ReturnType<typeof setTimeout> | undefined;
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
  const attempt = () => {
    window.scrollTo(0, y);
    if (performance.now() > until) stop?.();
    else if (Math.abs(window.scrollY - y) < 2) hold ??= setTimeout(end, HOLD_MS);
  };
  const grown = new ResizeObserver(attempt);
  const end = () => {
    grown.disconnect();
    clearTimeout(timer);
    clearTimeout(hold);
    for (const e of inputs) removeEventListener(e, end);
    stop = undefined;
  };
  const timer = setTimeout(end, WAIT_MS);
  stop = end;
  for (const e of inputs) addEventListener(e, end, { passive: true });
  grown.observe(document.body);
  attempt();
}

/**
 * A new page starts at the top; Back, Forward and a reload return to where the page was scrolled. Moves within one page
 * (a tab, a filter) keep the position. A #fragment is scrolled to if it is there already, else by the page itself, and the Games list's own scroll
 * box by views/Games.tsx.
 */
export function useScrollMemory() {
  const { key, pathname, hash } = useLocation();
  const nav: string = useNavigationType();
  const entry = entryKey(key, pathname);
  const here = useRef<{ entry: string; pathname: string }>(undefined);

  useEffect(() => {
    // the browser would scroll before the page is drawn
    history.scrollRestoration = 'manual';
    const onScroll = () => {
      // a page still growing back is not where the user left it
      if (!stop && here.current) remember((scrolls ??= savedScrolls()), here.current.entry, window.scrollY);
    };
    const save = () => {
      try {
        sessionStorage.setItem(STORE, JSON.stringify([...(scrolls ?? [])]));
      } catch {
        /* storage blocked or full: only a reload loses its place */
      }
    };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('pagehide', save);
    return () => {
      removeEventListener('scroll', onScroll);
      removeEventListener('pagehide', save);
    };
  }, []);

  useLayoutEffect(() => {
    scrolls ??= savedScrolls();
    const before = here.current;
    if (before?.entry === entry) return;
    here.current = { entry, pathname };
    // the page tidied its own URL while it was still growing back
    if (stop && nav === 'REPLACE' && before?.pathname === pathname) {
      remember(scrolls, entry, target);
      return;
    }
    stop?.();
    const y = nav === 'POP' ? scrolls.get(entry) : undefined;
    returned = y !== undefined;
    if (hash && y === undefined) {
      if (nav !== 'POP') document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
      return;
    }
    if (y !== undefined) restore(y);
    else if (before?.pathname !== pathname) window.scrollTo(0, 0);
    else remember(scrolls, entry, window.scrollY);
  }, [entry, pathname, hash, nav]);
}
