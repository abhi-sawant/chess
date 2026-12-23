import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { db, type OpeningDrill } from '../db/schema';
import UndoBar from '../review/ui/UndoBar';
import Icon from '../ui/Icon';
import { formatSans, type CourseInfo } from './courses';
import { dueLabel, isDue, sideMoves } from './drill';
import { removeLine, resetLine } from './drillStore';
import { conflictOf } from './repertoire';
import { useRepertoire } from './repertoireStore';
import { drillHref } from './useCourses';
import { useNow } from './useDue';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/** lines shown before Show all */
const SHOWN = 6;

/** On the trainer page: every practised line, the next review first. Nothing before the first one. */
export default function MyLines({ courses }: { courses: CourseInfo[] }) {
  const tick = useNow();
  const drills = useLiveQuery(() => db.openingDrills.orderBy('due').toArray(), []);
  const white = useRepertoire('white');
  const black = useRepertoire('black');
  const [all, setAll] = useState(false);
  const [undo, setUndo] = useState<{ id: number; label: string; run: () => Promise<unknown> }>();
  const change = async (label: string, run: Promise<() => Promise<unknown>>) => {
    const back = await run;
    setUndo((u) => ({ id: (u?.id ?? 0) + 1, label, run: back }));
  };
  const undoBar = undo && (
    <UndoBar
      key={undo.id}
      label={undo.label}
      onUndo={() => {
        void undo.run();
        setUndo(undefined);
      }}
      onDone={() => setUndo(undefined)}
    />
  );
  if (!drills?.length) return undoBar;

  // a line reset since the last tick is due already
  const now = drills.reduce(
    (t, d) => (!d.reps && !d.interval && d.updatedAt > t.toISOString() ? new Date(d.updatedAt) : t),
    tick,
  );
  const due = drills.filter((d) => isDue(d, now)).length;
  const families = new Map(courses.map((c) => [c.slug, c.family]));
  const row = (d: OpeningDrill) => {
    const family = families.get(d.slug);
    const moves = sideMoves(d.sans, d.side);
    const side = d.side === 'white' ? 'White' : 'Black';
    const of = `${d.name}, as ${side}`;
    const chosen = d.side === 'white' ? white : black;
    const other = chosen && conflictOf(chosen, d.side, d.sans);
    return (
      <li key={d.id} className="flex items-center gap-1 pr-2 hover:bg-muted">
        <Link
          to={drillHref(d)}
          title="Practise this line"
          className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 px-4 py-2 text-sm text-foreground no-underline"
        >
          <span className="min-w-0 flex-[1_1_16rem]">
            <span className="font-medium">{d.name}</span>{' '}
            <span className="text-xs text-muted-foreground">
              {family && !d.name.startsWith(family) ? `${family} · ` : ''}
              as {side} · {moves} {moves === 1 ? 'move' : 'moves'}
              {other && ` · your repertoire plays ${formatSans([other.san], other.ply)}`}
            </span>
          </span>
          <span className="flex items-baseline gap-x-3 text-xs text-muted-foreground tabular-nums sm:justify-end">
            <span className="sm:w-24" title="Runs in a row without a mistake">
              Streak {d.reps}
            </span>
            <span className={cn('sm:w-24', isDue(d, now) && 'font-semibold text-foreground')}>
              {dueLabel(d, now).replace(/^./, (c) => c.toUpperCase())}
            </span>
          </span>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Reset ${of}`}
          title="Reset: start over with this line, due now"
          onClick={() => void change('Line reset', resetLine(d))}
        >
          <Icon name="retry" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Remove ${of}`}
          title="Remove from your lines"
          onClick={() => void change('Line removed', removeLine(d))}
        >
          <Icon name="x" />
        </Button>
      </li>
    );
  };
  return (
    <>
      <Card flush>
        <CardHeader>
          <CardTitle>My lines</CardTitle>
          <p>
            {drills.length} practised
            {due ? ` · ${due} due for review` : ` · next review ${dueLabel(drills[0], now)}`}
          </p>
        </CardHeader>
        <ul className="divide-y divide-border">{(all ? drills : drills.slice(0, SHOWN)).map(row)}</ul>
        {drills.length > SHOWN && (
          <div className="p-3 text-center">
            <Button variant="outline" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all (${drills.length})`}
            </Button>
          </div>
        )}
      </Card>
      {undoBar}
    </>
  );
}
