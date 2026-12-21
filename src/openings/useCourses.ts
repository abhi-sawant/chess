import { useEffect, useState } from 'react';
import type { OpeningDrill } from '../db/schema';
import { loadCourses, type CourseInfo, type OpeningLine } from './courses';

/** Where a line opens in the trainer: at the end of its moves. */
export const lineHref = (c: Pick<CourseInfo, 'slug'>, line: Pick<OpeningLine, 'sans'>) =>
  `/openings/learn/${c.slug}?m=${encodeURIComponent(line.sans.join('_'))}&ply=${line.sans.length}`;

/** Where a practised line opens: in practice mode. */
export const drillHref = (d: Pick<OpeningDrill, 'slug' | 'sans'>) =>
  `/openings/learn/${d.slug}?m=${encodeURIComponent(d.sans.join('_'))}&practice=1`;

export function useCourses(): CourseInfo[] | undefined {
  const [courses, setCourses] = useState<CourseInfo[]>();
  useEffect(() => {
    let live = true;
    void loadCourses().then((c) => live && setCourses(c));
    return () => {
      live = false;
    };
  }, []);
  return courses;
}
