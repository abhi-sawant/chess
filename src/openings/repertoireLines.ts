import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { db, type OpeningDrill } from '../db/schema';
import { courseFamily, openingData, slugify, type CourseInfo } from './courses';
import { openingAt } from './detectOpening';
import { drillId } from './drillCard';
import { familyOf } from './family';
import { epdsOf, repertoireReport, type Side } from './repertoire';
import { useRepertoire } from './repertoireStore';
import { drillHref } from './useCourses';

/** A line of the repertoire as the trainer practises it: an ordinary practised line, with its review card. */
export interface RepertoireLine {
  sans: string[];
  slug: string;
  name: string;
  /** undefined before its first run */
  card?: OpeningDrill;
  due?: string;
}

/** The opening a line belongs to, from the last of its positions that has a name. */
export function openingOf(
  sans: readonly string[],
  slugs: ReadonlySet<string>,
): { slug: string; name: string } | undefined {
  for (const epd of epdsOf(sans).reverse()) {
    const o = openingAt(epd);
    const slug = o && slugify(courseFamily(familyOf(o.name)));
    if (slug && slugs.has(slug)) return { slug, name: o.name };
  }
  return undefined;
}

/** Where a line of the repertoire opens in practice: afterwards it leads back here, and on to the next one. */
export const practiceHref = (l: Pick<RepertoireLine, 'slug' | 'sans'>, side: Side) =>
  `${drillHref({ ...l, side })}&rep=1`;

/** Every line of one side with its review card, the most common first; undefined until they are read. */
export function useRepertoireLines(side: Side, courses: CourseInfo[] | undefined): RepertoireLine[] | undefined {
  const chosen = useRepertoire(side);
  const lines = useMemo(() => {
    if (!chosen || !courses) return undefined;
    const slugs = new Set(courses.map((c) => c.slug));
    return repertoireReport(side, chosen, openingData()).lines.flatMap((sans) => {
      const o = openingOf(sans, slugs);
      return o ? [{ sans, ...o }] : [];
    });
  }, [side, chosen, courses]);
  const read = useLiveQuery(
    async () =>
      lines && { lines, cards: await db.openingDrills.bulkGet(lines.map((l) => drillId(l.slug, l.sans, side))) },
    [lines, side],
  );
  if (!lines || read?.lines !== lines) return undefined;
  return lines.map((l, i) => ({ ...l, card: read.cards[i], due: read.cards[i]?.due }));
}
