import { useEffect, useState } from 'react';
import { loadCourses, type CourseInfo, type OpeningLine } from './courses';

/** Where a line opens in the trainer: at the end of its moves. */
export const lineHref = (c: Pick<CourseInfo, 'slug'>, line: Pick<OpeningLine, 'sans'>) =>
  `/openings/learn/${c.slug}?m=${encodeURIComponent(line.sans.join('_'))}&ply=${line.sans.length}`;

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
