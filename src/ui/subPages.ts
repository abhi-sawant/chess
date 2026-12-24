// The pages inside Insights and Puzzles. The sidebar lists them under their section (ui/Sidebar.tsx).
import { parseRunId, runHome } from '../puzzles/run';
import { cleanPath } from './pageTitle';

export const INSIGHT_TABS = [
  ['results', 'Results'],
  ['when', 'When you play'],
  ['openings', 'Openings'],
  ['quality', 'Play quality'],
  ['time', 'Clock'],
] as const;
export type InsightTab = (typeof INSIGHT_TABS)[number][0];

export const insightTab = (search: string): InsightTab => {
  const asked = new URLSearchParams(search).get('tab');
  return INSIGHT_TABS.find(([t]) => t === asked)?.[0] ?? 'results';
};

/** The same filters on another tab of Insights. */
export function insightSearch(search: string, tab: InsightTab): string {
  const p = new URLSearchParams(search);
  if (tab === 'results') p.delete('tab');
  else p.set('tab', tab);
  const q = p.toString();
  return q ? `?${q}` : '';
}

export const PUZZLE_GROUPS: { name: string; pages: [to: string, label: string][] }[] = [
  {
    name: 'Overview',
    pages: [
      ['/puzzles', 'Dashboard'],
      ['/puzzles/history', 'History'],
    ],
  },
  {
    name: 'Practice',
    pages: [
      ['/puzzles/train', 'Train'],
      ['/puzzles/daily', 'Daily'],
      ['/puzzles/review', 'Review'],
      ['/puzzles/train/mine', 'My games'],
      ['/puzzles/themes', 'Themes'],
      ['/puzzles/openings', 'Openings'],
    ],
  },
  {
    name: 'Timed runs',
    pages: [
      ['/puzzles/storm', 'Storm'],
      ['/puzzles/streak', 'Streak'],
      ['/puzzles/rush', 'Rush'],
    ],
  },
  {
    name: 'Exercises',
    pages: [
      ['/puzzles/guess', 'Guess the move'],
      ['/puzzles/spot', 'Find the blunder'],
      ['/puzzles/sets', 'Puzzle sets'],
    ],
  },
];

const PUZZLE_PAGES = PUZZLE_GROUPS.flatMap((g) => g.pages);

/** The listed page a puzzle path belongs to: training one theme or opening counts as its list. '' for none. */
export function puzzlePage(pathname: string): string {
  const path = cleanPath(pathname);
  if (PUZZLE_PAGES.some(([to]) => to === path)) return path;
  if (path.startsWith('/puzzles/train/opening:')) return '/puzzles/openings';
  if (path === '/puzzles/train/mix') return '/puzzles/train';
  const exercise = /^\/puzzles\/(guess|spot|sets)\//.exec(path);
  if (exercise) return `/puzzles/${exercise[1]}`;
  if (path.startsWith('/puzzles/runs/')) {
    // the run's mode is in capitals nowhere, so the cleaned path reads the same
    const run = parseRunId(path.slice(14));
    return run ? runHome(run.mode) : '';
  }
  return path.startsWith('/puzzles/train/') ? '/puzzles/themes' : '';
}

/** The section a page is in and its name there, for the small screens' top bar. */
export function sectionPage(pathname: string, search: string): { section: string; page?: string } | undefined {
  const path = cleanPath(pathname);
  if (path === '/insights')
    return { section: 'Insights', page: INSIGHT_TABS.find(([t]) => t === insightTab(search))![1] };
  if (path !== '/puzzles' && !path.startsWith('/puzzles/')) return undefined;
  const at = puzzlePage(decodeURIComponent(path));
  return { section: 'Puzzles', page: PUZZLE_PAGES.find(([to]) => to === at)?.[1] };
}
