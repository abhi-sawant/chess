import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useSearchParams } from 'react-router-dom';
import { db } from '../db/schema';
import { dueLabel } from '../openings/drill';
import { useGameFacts } from '../db/useGameFacts';
import { courseFamily, formatSans, type CourseInfo, type OpeningLine } from '../openings/courses';
import { drillHref, lineHref, useCourses } from '../openings/useCourses';
import Icon from '../ui/Icon';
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
type Group = (typeof GROUPS)[number]['k'];

const inGroup = (c: CourseInfo, g: Group) =>
  g === 'all' || (g === 'other' ? c.root[0] !== 'e4' && c.root[0] !== 'd4' : c.root[0] === g);

export default function OpeningTrainer() {
  const courses = useCourses();
  const facts = useGameFacts();
  const [params, setParams] = useSearchParams();
  const group: Group = GROUPS.find((g) => g.k === params.get('group'))?.k ?? 'all';
  const mine = params.get('mine') === '1';
  const [q, setQ] = useState('');
  const [now] = useState(() => new Date());
  /** practised lines: how many, the ones due (oldest first) and, when none is, the next one */
  const drills = useLiveQuery(async () => {
    const at = new Date().toISOString();
    const [total, due, next] = await Promise.all([
      db.openingDrills.count(),
      db.openingDrills.where('due').belowOrEqual(at).limit(30).toArray(),
      db.openingDrills.where('due').above(at).first(),
    ]);
    return { total, due, next };
  });
  const familyOfSlug = new Map((courses ?? []).map((c) => [c.slug, c.family]));

  const played = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of facts ?? []) {
      if (!f.myResult || !f.opening.family) continue;
      const k = courseFamily(f.opening.family);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [facts]);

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

  const needle = q.trim().toLowerCase();
  const shown = (courses ?? []).filter(
    (c) => inGroup(c, group) && (!mine || played.has(c.family)) && (!needle || c.family.toLowerCase().includes(needle)),
  );
  // a search also finds variations by name ("najdorf"), in courses the family filter didn't match
  const lines: { c: CourseInfo; l: OpeningLine }[] = [];
  if (needle.length >= 3)
    for (const c of courses ?? []) {
      if (!inGroup(c, group) || (mine && !played.has(c.family))) continue;
      for (const l of c.lines)
        if (lines.length < 40 && l.variation.toLowerCase().includes(needle)) lines.push({ c, l });
    }
  const traps = (courses ?? []).flatMap((c) => c.traps.map((l) => ({ c, l })));

  return (
    <>
      <PageHeader
        title="Opening trainer"
        end={courses && <span className="text-sm text-muted-foreground">{shown.length} openings</span>}
      >
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find an opening or variation"
          aria-label="Find an opening or variation"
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

      {!courses ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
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
          {lines.length > 0 && (
            <Card flush>
              <CardHeader>
                <CardTitle>Variations</CardTitle>
              </CardHeader>
              <ul className="divide-y divide-border">
                {lines.map(({ c, l }) => (
                  <li key={l.name + l.sans.join()}>
                    <Link
                      to={lineHref(c, l)}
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
            </Card>
          )}

          {shown.length === 0 && lines.length === 0 ? (
            <Card>
              <EmptyState title="No opening matches">Try another name, or clear the filters.</EmptyState>
            </Card>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
              {shown.map((c) => {
                const n = played.get(c.family);
                return (
                  <Link
                    key={c.slug}
                    to={`/openings/learn/${c.slug}`}
                    className="grid content-start gap-1 rounded-xl border bg-card px-4 py-3 text-foreground no-underline shadow-xs transition-colors hover:border-primary"
                  >
                    <span className="flex items-start gap-2">
                      <strong className="min-w-0 flex-1 leading-snug">{c.family}</strong>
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
