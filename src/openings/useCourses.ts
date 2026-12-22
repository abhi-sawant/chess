import { useEffect, useState } from 'react';
import type { OpeningDrill } from '../db/schema';
import { loadCourses, type CourseInfo, type OpeningLine } from './courses';
import type { CoursePitfall } from './pitfalls';

/** Where a line opens in the trainer: at the end of its moves. */
export const lineHref = (c: Pick<CourseInfo, 'slug'>, line: Pick<OpeningLine, 'sans'>) =>
  `/openings/learn/${c.slug}?m=${encodeURIComponent(line.sans.join('_'))}&ply=${line.sans.length}`;

/** Where a common mistake opens: on the mistake, with its refutation as a variation. */
export const pitfallHref = (c: Pick<CourseInfo, 'slug'>, p: Pick<CoursePitfall, 'path' | 'san'>) =>
  `/openings/learn/${c.slug}?m=${encodeURIComponent(p.path.join('_'))}&ply=${p.path.length}&pit=${encodeURIComponent(p.san)}`;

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
