import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { db } from '../db/schema';
import { dueLabel } from '../openings/drill';
import { useGameFacts } from '../db/useGameFacts';
import { formatSans, type CourseInfo } from '../openings/courses';
import CoursesFailed from '../openings/CoursesFailed';
import { mostlyAs, playedCourses } from '../openings/playedSide';
import { searchOpenings } from '../openings/search';
import { drillHref, lineHref, useCourses } from '../openings/useCourses';
import { useNow } from '../openings/useDue';
import Icon from '../ui/Icon';
import { useSearchBox } from '../ui/useSearchBox';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, PageHeader } from '@/components/page-header';

/** /openings/learn: every opening family of the dataset, to open in the trainer. */

const GROUPS = [
  { k: 'all', label: 'All' },
  { k: 'e4', label: '1.e4' },
  { k: 'd4', label: '1.d4' },
  { k: 'other', label: 'Other' },
] as const;
/** variations shown at first, and added by Show more */
const LINES = 20;
type Group = (typeof GROUPS)[number]['k'];

const inGroup = (c: CourseInfo, g: Group) =>
  g === 'all' || (g === 'other' ? c.root[0] !== 'e4' && c.root[0] !== 'd4' : c.root[0] === g);

export default function OpeningTrainer() {
  const { courses, failed, retry } = useCourses();
  const facts = useGameFacts();
  const [params, setParams] = useSearchParams();
  const group: Group = GROUPS.find((g) => g.k === params.get('group'))?.k ?? 'all';
  const mine = params.get('mine') === '1';
  const now = useNow();
  /** practised lines: how many, the ones due (oldest first) and, when none is, the next one */
  const drills = useLiveQuery(async () => {
    const at = now.toISOString();
    const [total, due, next] = await Promise.all([
      db.openingDrills.count(),
      db.openingDrills.where('due').belowOrEqual(at).limit(30).toArray(),
      db.openingDrills.where('due').above(at).first(),
    ]);
    return { total, due, next };
  }, [now]);
  const familyOfSlug = new Map((courses ?? []).map((c) => [c.slug, c.family]));

  const played = useMemo(() => playedCourses(facts ?? []), [facts]);
  /** lines and openings open from the side the user mostly has them from */
  const asOf = (c: CourseInfo) => mostlyAs(played.get(c.family));

  const set = (patch: Record<string, string | null>) =>
    setParams(
      (p) => {
        for (const [k, v] of Object.entries(patch)) {
          if (v === null) p.delete(k);
          else p.set(k, v);
        }
        return p;
      },
      { replace: true },
    );

  const [q, setQ] = useSearchBox(params.get('q') ?? '', (text) => set({ q: text.trim() ? text : null }));
  const needle = q.trim();
  const { courses: shown, lines } = useMemo(
    () =>
      searchOpenings(
        mine
          ? (courses ?? [])
              .filter((c) => inGroup(c, group) && played.has(c.family))
              .sort((a, b) => played.get(b.family)!.games - played.get(a.family)!.games)
          : (courses ?? []).filter((c) => inGroup(c, group)),
        // one letter would match nearly every line
        needle.length > 1 ? needle : '',
      ),
    [courses, group, mine, played, needle],
  );
  /** more variations asked for, for this search */
  const [more, setMore] = useState({ needle: '', n: LINES });
  const limit = more.needle === needle ? more.n : LINES;
  const traps = (courses ?? []).flatMap((c) => c.traps.map((l) => ({ c, l })));

  return (
    <>
      <PageHeader
        title="Opening trainer"
        end={
          courses && (
            <span className="text-sm text-muted-foreground" role="status">
              {shown.length} {shown.length === 1 ? 'opening' : 'openings'}
              {lines.length > 0 && ` · ${lines.length} ${lines.length === 1 ? 'variation' : 'variations'}`}
            </span>
          )
        }
      >
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Name, ECO code or moves"
          aria-label="Find an opening or variation by name, ECO code or moves"
          className="w-64 max-sm:w-full"
        />
        <ButtonGroup aria-label="First move">
          {GROUPS.map((g) => (
            <ButtonGroupItem
              key={g.k}
              active={group === g.k}
              onClick={() => set({ group: g.k === 'all' ? null : g.k })}
            >
              {g.label}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
        {played.size > 0 && (
          <Chip on={mine} onClick={() => set({ mine: mine ? null : '1' })}>
            Played by me
          </Chip>
        )}
      </PageHeader>

      {!courses && failed ? (
        <CoursesFailed retry={retry} />
      ) : !courses ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3">
          {Array.from({ length: 12 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4">
          {!!drills?.total && !needle && (
            <Card flush>
              <CardHeader>
                <CardTitle>Practice</CardTitle>
                <p>
                  {drills.total} {drills.total === 1 ? 'line' : 'lines'} practised
                  {drills.due.length
                    ? ` · ${drills.due.length}${drills.due.length === 30 ? '+' : ''} due for review`
                    : drills.next
                      ? ` · next review ${dueLabel(drills.next, now)}`
                      : ''}
                </p>
              </CardHeader>
              {drills.due.length > 0 && (
                <ul className="divide-y divide-border">
                  {drills.due.map((d) => (
                    <li key={d.id}>
                      <Link
                        to={drillHref(d)}
                        className="flex flex-wrap items-baseline gap-x-2 px-4 py-2 text-sm text-foreground no-underline hover:bg-muted"
                      >
                        <span className="font-medium">{d.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {familyOfSlug.get(d.slug) && !d.name.startsWith(familyOfSlug.get(d.slug)!)
                            ? `${familyOfSlug.get(d.slug)} · `
                            : ''}
                          as {d.side === 'white' ? 'White' : 'Black'} · {Math.ceil(d.sans.length / 2)} moves
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          {shown.length === 0 && lines.length === 0 ? (
            <Card>
              <EmptyState title="No opening matches">Try another name, or clear the filters.</EmptyState>
            </Card>
          ) : shown.length === 0 ? null : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3">
              {shown.map((c) => {
                const n = played.get(c.family)?.games;
                const as = asOf(c);
                return (
                  <Link
                    key={c.slug}
                    to={`/openings/learn/${c.slug}${as ? `?as=${as}` : ''}`}
                    className="grid grid-cols-[minmax(0,1fr)] content-start gap-1 rounded-xl border bg-card px-4 py-3 text-foreground no-underline shadow-xs transition-colors hover:border-primary"
                  >
                    <span className="flex flex-wrap items-start gap-2">
                      <strong className="min-w-0 flex-[1_1_5rem] leading-snug">{c.family}</strong>
                      {n ? (
                        <Badge variant="tag" title={`You have played it in ${n.toLocaleString()} games`}>
                          {n.toLocaleString()} played
                        </Badge>
                      ) : null}
                    </span>
                    <span className="truncate text-sm text-muted-foreground">{formatSans(c.root)}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span>
                        {c.eco[0] === c.eco[1] ? c.eco[0] : `${c.eco[0]}–${c.eco[1]}`} · {c.lines.length}{' '}
                        {c.lines.length === 1 ? 'line' : 'lines'} · for {c.side === 'white' ? 'White' : 'Black'}
                      </span>
                      {c.traps.length > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-warn">
                          <Icon name="flame" size="sm" />
                          {c.traps.length} {c.traps.length === 1 ? 'trap' : 'traps'}
                        </span>
                      )}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}

          {lines.length > 0 && (
            <Card flush>
              <CardHeader>
                <CardTitle>Variations</CardTitle>
                {lines.length > limit && (
                  <p>
                    {limit} of {lines.length}
                  </p>
                )}
              </CardHeader>
              <ul className="divide-y divide-border">
                {lines.slice(0, limit).map(({ c, l }) => (
                  <li key={l.name + l.sans.join()}>
                    <Link
                      to={lineHref(c, l, asOf(c))}
                      className="flex flex-wrap items-baseline gap-x-2 px-4 py-2 text-sm text-foreground no-underline hover:bg-muted"
                    >
                      <span className="font-medium">{l.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {l.eco} · {formatSans(l.sans)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {lines.length > limit && (
                <div className="p-3 text-center">
                  <Button variant="outline" onClick={() => setMore({ needle, n: limit + 50 })}>
                    Show more ({lines.length - limit} left)
                  </Button>
                </div>
              )}
            </Card>
          )}

          {!needle && group === 'all' && !mine && traps.length > 0 && (
            <Card flush>
              <CardHeader>
                <CardTitle>Named traps</CardTitle>
              </CardHeader>
              <ul className="divide-y divide-border">
                {traps.map(({ c, l }) => (
                  <li key={l.name + l.sans.join()}>
                    <Link
                      to={lineHref(c, l)}
                      className="flex flex-wrap items-baseline gap-x-2 px-4 py-2 text-sm text-foreground no-underline hover:bg-muted"
                    >
                      <span className="font-medium">{l.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {l.eco} · {Math.ceil(l.sans.length / 2)} moves
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
