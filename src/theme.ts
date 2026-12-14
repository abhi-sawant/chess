import { useSyncExternalStore } from 'react';

/** 'system' follows prefers-color-scheme; the choice is kept in this browser only. */
export type ThemePref = 'system' | 'light' | 'dark';

const KEY = 'chess-stats:theme';
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
const subs = new Set<() => void>();

export function getThemePref(): ThemePref {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  return v === 'light' || v === 'dark' ? v : 'system';
}

export function resolvedTheme(pref = getThemePref()): 'light' | 'dark' {
  return pref === 'system' ? (media?.matches ? 'dark' : 'light') : pref;
}

export function applyTheme() {
  document.documentElement.dataset.theme = resolvedTheme();
  subs.forEach((f) => f());
}

export function setThemePref(p: ThemePref) {
  if (p === 'system') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, p);
  applyTheme();
}

media?.addEventListener('change', () => { if (getThemePref() === 'system') applyTheme(); });

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** The theme actually shown ('light' or 'dark'). */
export function useTheme(): 'light' | 'dark' {
  return useSyncExternalStore(subscribe, () => resolvedTheme(), () => 'light');
}
