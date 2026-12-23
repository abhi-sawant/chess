import { useSyncExternalStore } from 'react';

/** 'system' follows prefers-color-scheme; the choice is kept in this browser only. */
export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'chess-stats:theme';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
const subs = new Set<() => void>();

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system'; // storage is blocked
  }
}

export function resolvedTheme(pref = getThemePref()): 'light' | 'dark' {
  return pref === 'system' ? (media?.matches ? 'dark' : 'light') : pref;
}

/** Page background (--bg) per theme, used for the browser / installed-app title bar. index.html repeats these. */
const BAR: Record<'light' | 'dark', string> = { light: '#F4F6F4', dark: '#090D0C' };

export function applyTheme() {
  const t = resolvedTheme();
  document.documentElement.dataset.theme = t;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', BAR[t]);
  subs.forEach((f) => f());
}

export function setThemePref(p: ThemePref) {
  try {
    if (p === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, p);
  } catch {
    /* storage is blocked or full: the theme stays as it is */
  }
  applyTheme();
}

media?.addEventListener('change', () => {
  if (getThemePref() === 'system') applyTheme();
});

// The theme was changed in another tab (`key` is null when all of the site's storage was cleared).
if (typeof addEventListener === 'function') {
  addEventListener('storage', (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) applyTheme();
  });
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** The theme actually shown ('light' or 'dark'). */
export function useTheme(): 'light' | 'dark' {
  return useSyncExternalStore(
    subscribe,
    () => resolvedTheme(),
    () => 'light',
  );
}
