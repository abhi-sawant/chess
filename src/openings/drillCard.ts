import type { OpeningDrill } from '../db/schema';

/** The identity of a practised line's review card; kept apart from `drill.ts`, which needs chess.js. */

/** A line has one card for each side it is practised from. */
export const drillId = (slug: string, sans: readonly string[], side: 'white' | 'black') =>
  `${slug}|${side}|${sans.join(' ')}`;

/** The id before 3.0.0, one for both sides: `<slug>|<moves>`. */
export const oldDrillId = ({ slug, sans }: Pick<OpeningDrill, 'slug' | 'sans'>) => `${slug}|${sans.join(' ')}`;
export const isOldDrillId = (id: string) => !/^[^|]*\|(white|black)\|/.test(id);

/** The card under the id it has now, whatever app or backup file it comes from. */
export const withSideId = (d: OpeningDrill): OpeningDrill => {
  const id = drillId(d.slug, d.sans, d.side);
  return d.id === id ? d : { ...d, id };
};

/**
 * A card from an app that still shares one card between the sides, folded into the card of its side. The later
 * practice wins. That app may have practised from an outdated copy though: only a failed run (interval 0) shortens the
 * wait there, so any other shorter wait is an old one and the progress made here stays.
 */
export function foldOldCard(mine: OpeningDrill | undefined, old: OpeningDrill): OpeningDrill {
  const card = withSideId(old);
  if (!mine) return card;
  if (card.updatedAt <= mine.updatedAt) return mine;
  if (card.interval > 0 && card.interval < mine.interval)
    return { ...mine, lastAt: card.lastAt, updatedAt: card.updatedAt };
  return card;
}
