import { useEffect, useSyncExternalStore } from 'react';

const TITLES: Record<string, string> = {
  '/': 'Overview',
  '/games': 'Games',
  '/openings': 'Openings',
  '/insights': 'Insights',
  '/analysis': 'Analysis board',
  '/play': 'Play it out',
  '/endgames': 'Endgames',
  '/openings/learn': 'Opening trainer',
  '/openings/repertoire': 'Repertoire',
  '/import': 'Import',
  '/scout': 'Scout an opponent',
  '/settings': 'Settings',
  '/puzzles': 'Puzzles',
  '/puzzles/train': 'Training',
  '/puzzles/themes': 'Themes',
  '/puzzles/openings': 'Openings',
  '/puzzles/storm': 'Storm',
  '/puzzles/streak': 'Streak',
  '/puzzles/rush': 'Rush',
  '/puzzles/daily': 'Daily puzzle',
  '/puzzles/review': 'Puzzle review',
  '/puzzles/history': 'History',
  '/puzzles/more': 'More puzzles',
  '/puzzles/guess': 'Guess the move',
  '/puzzles/spot': 'Find the blunder',
  '/puzzles/sets': 'Puzzle sets',
};

/** Paths with a parameter. */
const PATTERNS: [RegExp, string][] = [
  [/^\/game\/[^/]+\/review$/, 'Game review'],
  [/^\/puzzles\/train\/[^/]+$/, 'Training'],
  [/^\/puzzles\/p\/[^/]+$/, 'Puzzle'],
  [/^\/puzzles\/runs\/[^/]+$/, 'Puzzle run'],
  [/^\/puzzles\/guess\/[^/]+$/, 'Guess the move'],
  [/^\/puzzles\/sets\/[^/]+$/, 'Puzzle set'],
  [/^\/openings\/learn\/[^/]+$/, 'Opening trainer'],
];

/** The path as the routes see it: a final slash and capital letters make no difference. */
export const cleanPath = (pathname: string) => pathname.replace(/\/+$/, '').toLowerCase() || '/';

/** The name of the page at an address; undefined where there is none. */
export function pageTitle(pathname: string, search = ''): string | undefined {
  const path = cleanPath(pathname);
  if (path === '/games' && new URLSearchParams(search).get('review') === 'todo') return 'To review';
  return TITLES[path] ?? PATTERNS.find(([re]) => re.test(path))?.[1];
}

let own: string | undefined;
const subs = new Set<() => void>();
const set = (title: string | undefined) => {
  own = title;
  subs.forEach((f) => f());
};

/** Names the browser tab after what the page shows (the opponent, the opening). Undefined keeps the page's name. */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    set(title);
    return () => set(undefined);
  }, [title]);
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
/** What the open page set with `usePageTitle`. */
export const useOwnTitle = () => useSyncExternalStore(subscribe, () => own);
