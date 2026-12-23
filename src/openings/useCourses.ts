import { useCallback, useEffect, useState } from 'react';
import type { OpeningDrill } from '../db/schema';
import { bookOf, hasBook, loadCourses, type BookNode, type CourseInfo, type OpeningLine } from './courses';
import type { CoursePitfall } from './pitfalls';

/** Where a line opens in the trainer: at the end of its moves. */
export const lineHref = (c: Pick<CourseInfo, 'slug'>, line: Pick<OpeningLine, 'sans'>) =>
  `/openings/learn/${c.slug}?m=${encodeURIComponent(line.sans.join('_'))}&ply=${line.sans.length}`;

/** Where a common mistake opens: on the mistake, with its refutation as a variation. */
export const pitfallHref = (c: Pick<CourseInfo, 'slug'>, p: Pick<CoursePitfall, 'path' | 'san'>) =>
  `/openings/learn/${c.slug}?m=${encodeURIComponent(p.path.join('_'))}&ply=${p.path.length}&pit=${encodeURIComponent(p.san)}`;

/** Where a practised line opens: in practice mode, from the side of its card. */
export const drillHref = (d: Pick<OpeningDrill, 'slug' | 'sans' | 'side'>) =>
  `/openings/learn/${d.slug}?m=${encodeURIComponent(d.sans.join('_'))}&practice=1&side=${d.side}`;

/** The courses, once loaded. `failed`: they could not be; `retry` loads them again (`failed` stays until it works). */
export function useCourses(): { courses?: CourseInfo[]; failed: boolean; retry: () => void } {
  const [courses, setCourses] = useState<CourseInfo[]>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    loadCourses().then(
      (c) => {
        setCourses(c);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, []);
  useEffect(load, [load]);
  return { courses, failed, retry: load };
}

/** A course's book. The first build of a big one takes a moment: undefined until then, so a placeholder can be shown. */
export function useBook(course: CourseInfo): BookNode | undefined {
  const [, built] = useState<CourseInfo>();
  const ready = hasBook(course);
  useEffect(() => {
    if (ready) return;
    // after the placeholder has been painted
    const h = setTimeout(() => {
      bookOf(course);
      built(course);
    }, 20);
    return () => clearTimeout(h);
  }, [course, ready]);
  return ready ? bookOf(course) : undefined;
}
