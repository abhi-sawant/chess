// What the global search finds to train: opening courses and puzzle themes. The search loads this module when it is first
// used: the course names come with every line of the openings, which must stay out of the first load.
import { courseHref, courseNames } from '../openings/courses';
import { THEME_GROUPS } from '../puzzles/themes';
import { foldText, hasWords, searchWords } from '../searchText';
import type { Hit } from './searchHits';

const COURSES = 3;
const THEMES = 3;

/** The matching names, those that start with the search first; otherwise in the order they came. */
export function trainingHits(query: string, courses: readonly string[]): Hit[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const text = words.join(' ');
  const pick = (hits: Hit[], max: number) => {
    const found = hits.map((h) => ({ h, name: foldText(h.label) })).filter((x) => hasWords(x.name, words));
    const starts = (x: (typeof found)[number]) => Number(x.name.startsWith(text));
    return found
      .sort((a, b) => starts(b) - starts(a))
      .slice(0, max)
      .map((x) => x.h);
  };
  return [
    ...pick(
      courses.map((label) => ({ kind: 'course', label, to: courseHref(label) })),
      COURSES,
    ),
    ...pick(
      THEME_GROUPS.flatMap((g) => g.themes).map((t) => ({
        kind: 'theme',
        label: t.name,
        to: `/puzzles/train/${t.key}`,
      })),
      THEMES,
    ),
  ];
}

/** Without the courses (their file could not be loaded) the themes are still found. */
export const findTraining = async (query: string): Promise<Hit[]> =>
  trainingHits(query, await courseNames().catch(() => []));
