import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { GameFact } from '../db/gameFacts';
import { db } from '../db/schema';
import { courseHref } from '../openings/courses';
import { familyOf, UNCLASSIFIED } from '../openings/family';
import { bookStats, type BookExitRow } from './bookStats';
import { bookLeaves, indexStamp } from './client';

/** Your own ways out of the book that are listed. */
const SHOWN = 3;
/** With fewer games there is nothing to say about a habit. */
const MIN = 5;

/**
 * Where the games of one opening (`own`) leave the opening book, and your most frequent ways out of it, each opening
 * the line in the trainer. Nothing until the games are indexed.
 */
export default function LeftBook({ own }: { own: GameFact[] }) {
  const ids = useMemo(() => own.map((g) => g.id), [own]);
  const found = useLiveQuery(async () => {
    if (ids.length < MIN || !(await indexStamp())) return undefined;
    const leaves = await Promise.resolve(bookLeaves(ids).catch(() => undefined));
    if (!leaves) return undefined;
    const stats = bookStats(own, leaves);
    const exits = stats.exits.filter((e) => e.mine).slice(0, SHOWN);
    const games = await db.games.bulkGet(exits.map((e) => e.gameId));
    return {
      own,
      stats,
      exits: exits.flatMap((e, i): (BookExitRow & { path: string[]; san: string; name: string })[] => {
        const g = games[i];
        return g ? [{ ...e, path: g.moves.slice(0, e.ply - 1), san: g.moves[e.ply - 1], name: g.opening.name }] : [];
      }),
    };
  }, [ids, own]);
  if (!found || found.own !== own || !found.stats.me) return null;
  const { stats, exits } = found;
  const share = (n: number) => `${Math.round((n / stats.games) * 100)}%`;
  return (
    <div className="mt-4 text-sm">
      <h3 className="mb-1 text-sm font-semibold">Leaving the book</h3>
      <p className="text-muted-foreground">
        You leave it first in {share(stats.me)} of these games, usually at move {stats.move}; your opponent in{' '}
        {share(stats.opp)}.
      </p>
      {exits.length > 0 && (
        <ul className="mt-1.5 grid gap-1">
          {exits.map((e) => (
            <li key={`${e.gameId}${e.ply}`} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>
                <b className="font-semibold">
                  {Math.ceil(e.ply / 2)}
                  {e.ply % 2 ? '. ' : '... '}
                  {e.san}
                </b>{' '}
                <span className="text-xs text-muted-foreground">
                  in {e.games} games, score {e.pct}%
                </span>
              </span>
              {familyOf(e.name) !== UNCLASSIFIED.family && (
                <Link
                  to={courseHref(e.name, e.path, e.ply % 2 ? 'white' : 'black')}
                  className="text-xs"
                  aria-label={`See the book moves instead of ${e.san}`}
                >
                  See the book moves
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
