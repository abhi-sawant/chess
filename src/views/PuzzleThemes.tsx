import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { PageHeader } from '@/components/page-header';
import { db } from '../db/schema';
import type { PuzzleMeta } from '../puzzles/codec';
import { useAttempts } from '../puzzles/store';
import { inScope, themeStats, themeVerdict, type ThemeStat } from '../puzzles/stats';
import { groupsFor, openingName, yourOpenings } from '../puzzles/themes';
import { NotInstalled, PUZZLE_HEADER, PuzzleNav } from '../puzzles/ui/common';
import { Skeleton } from '@/components/ui/skeleton';
import { useMyPuzzles } from '../puzzles/myPuzzles';
import { usePuzzleMeta } from '../puzzles/ui/hooks';

/** Counts per theme and per opening family, from the shard counts in meta.json. */
function totals(meta: PuzzleMeta) {
  const themes = new Map<string, number>();
  const openings = new Map<string, number>();
  for (const s of meta.shards) {
    for (const [i, n] of Object.entries(s.themes)) {
      const k = meta.themes[+i];
      themes.set(k, (themes.get(k) ?? 0) + n);
    }
    for (const [i, n] of Object.entries(s.openings)) {
      const k = meta.openings[+i];
      openings.set(k, (openings.get(k) ?? 0) + n);
    }
  }
  return { themes, openings };
}

function Tile({
  to,
  name,
  desc,
  count,
  counting,
  stat,
}: {
  to: string;
  name: string;
  desc?: string;
  count?: number;
  /** the count is still being worked out */
  counting?: boolean;
  stat?: ThemeStat;
}) {
  const verdict = stat && themeVerdict(stat);
  return (
    <Link
      to={to}
      className="flex flex-col gap-1 rounded-xl border border-border bg-card px-3.5 py-3 text-foreground no-underline transition-colors hover:border-primary hover:bg-muted"
    >
      <b className="font-semibold">{name}</b>
      {desc && <small className="text-xs leading-snug text-muted-foreground">{desc}</small>}
      <span className="mt-auto flex justify-between gap-2 pt-1.5 text-xs text-muted-foreground">
        {counting && <Skeleton className="my-0.5 h-3 w-20" />}
        {count !== undefined && <span>{count.toLocaleString()} puzzles</span>}
        {stat && (
          <span
            className={verdict === 'strong' ? 'text-ok' : verdict === 'weak' ? 'text-destructive' : ''}
            title="Rated training"
          >
            {stat.pct}% of {stat.played}
          </span>
        )}
      </span>
    </Link>
  );
}

export default function PuzzleThemes() {
  const meta = usePuzzleMeta();
  const attempts = useAttempts();
  const { puzzles: mine, failed: mineFailed } = useMyPuzzles();
  const counts = useMemo(() => (meta ? totals(meta) : undefined), [meta]);
  const stats = useMemo(
    () => new Map(themeStats(inScope(attempts ?? [], 'rated')).map((s) => [s.theme, s])),
    [attempts],
  );

  return (
    <>
      <PageHeader title="Puzzles" className={PUZZLE_HEADER}>
        <PuzzleNav />
      </PageHeader>
      {meta === null && <NotInstalled />}
      <Card>
        <h2>Recommended</h2>
        <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2.5">
          <Tile
            to="/puzzles/train/mix"
            name="Healthy mix"
            desc="A bit of everything, matched to your rating."
            count={meta?.total}
          />
          <Tile
            to="/puzzles/train/mine"
            name="From my games"
            desc="Your own reviewed mistakes, as puzzles."
            count={mine?.length}
            counting={!mine && !mineFailed}
          />
          <Tile to="/puzzles/openings" name="By opening" desc="Your own openings first, then all of them." />
        </div>
      </Card>
      {meta &&
        counts &&
        groupsFor(meta.themes).map((g) => (
          <Card key={g.name}>
            <h2>{g.name}</h2>
            <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-2.5">
              {g.themes.map((t) => (
                <Tile
                  key={t.key}
                  to={`/puzzles/train/${t.key}`}
                  name={t.name}
                  desc={t.desc}
                  count={counts.themes.get(t.key)}
                  stat={stats.get(t.key)}
                />
              ))}
            </div>
          </Card>
        ))}
    </>
  );
}

export function PuzzleOpenings() {
  const meta = usePuzzleMeta();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    if (!meta) return [];
    const { openings } = totals(meta);
    return meta.families
      .map((i) => meta.openings[i])
      .map((k) => ({ k, n: openings.get(k) ?? 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
  }, [meta]);
  // one opening family per game of yours, read from the index alone
  const played = useLiveQuery(
    async () =>
      (await db.gameFacts.orderBy('[myResult+opening.family]').keys()).map((k) => (k as unknown as string[])[1]),
    [],
  );
  const yours = useMemo(
    () =>
      yourOpenings(
        played ?? [],
        list.map((x) => x.k),
      ),
    [played, list],
  );
  const shown = q ? list.filter((x) => openingName(x.k).toLowerCase().includes(q.toLowerCase())) : list;
  return (
    <>
      <PageHeader
        title="Puzzles"
        className={PUZZLE_HEADER}
        end={
          meta !== null && (
            <Input
              type="search"
              placeholder="Filter openings"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="w-40 max-sm:w-[calc(100vw-1.5rem)] min-[961px]:max-[1400px]:w-34"
              aria-label="Filter openings"
            />
          )
        }
      >
        <PuzzleNav />
      </PageHeader>
      {meta === null ? (
        <NotInstalled />
      ) : (
        <>
          {!q && yours.length > 0 && (
            <Card>
              <h2>Your openings</h2>
              <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
                {yours.map((x) => (
                  <Tile
                    key={x.tag}
                    to={`/puzzles/train/opening:${x.tag}`}
                    name={openingName(x.tag)}
                    desc={`In ${x.games.toLocaleString()} of your games`}
                    count={list.find((o) => o.k === x.tag)?.n}
                  />
                ))}
              </div>
            </Card>
          )}
          <Card>
            <h2>{list.length} openings</h2>
            <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
              {shown.map((x) => (
                <Tile key={x.k} to={`/puzzles/train/opening:${x.k}`} name={openingName(x.k)} count={x.n} />
              ))}
            </div>
          </Card>
        </>
      )}
    </>
  );
}
