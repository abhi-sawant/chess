import { useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { formatSans, openingData, type CourseInfo } from '../openings/courses';
import CoursesFailed from '../openings/CoursesFailed';
import { dueLabel, isDue } from '../openings/drill';
import { lineChange, movesFromGames, nextLine, repertoireReport, type Side } from '../openings/repertoire';
import { openingOf, practiceHref, useRepertoireLines } from '../openings/repertoireLines';
import { clearSide, putMoves, useMyOpenings, useRepertoire } from '../openings/repertoireStore';
import { lineHref, useCourses } from '../openings/useCourses';
import { useNow } from '../openings/useDue';
import UndoBar from '../review/ui/UndoBar';
import { count_, games_ } from '../ui/format';
import Icon from '../ui/Icon';
import { ShowAll } from '../ui/ShowAll';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, PageHeader } from '@/components/page-header';
import { cn } from '@/lib/utils';

/** /openings/repertoire?side=black: the user's move in every position they prepared, what is missing, and practice. */

/** rows of a list before Show all */
const SHOWN = 6;
/** a move played instead this often is worth a mention; once is a slip */
const MIN_LEFT = 2;

const share = (reach: number) => `${reach >= 0.1 ? Math.round(reach * 100) : (reach * 100).toFixed(1)}%`;

function Rows<T>({
  title,
  note,
  items,
  row,
}: {
  title: string;
  note: ReactNode;
  items: T[];
  row: (x: T) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  return (
    <Card flush className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <p>{note}</p>
      </CardHeader>
      {items.length > 0 && <ul className="divide-y divide-border">{(all ? items : items.slice(0, SHOWN)).map(row)}</ul>}
      {items.length > SHOWN && !all && (
        <ShowAll total={items.length} onClick={() => setAll(true)} className="p-3 text-center" />
      )}
    </Card>
  );
}

const ROW = 'flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 text-sm';

export default function Repertoire() {
  const [params, setParams] = useSearchParams();
  const side: Side = params.get('side') === 'black' ? 'black' : 'white';
  const { courses, failed, retry } = useCourses();
  return (
    <>
      {courses ? (
        <SidePage key={side} side={side} courses={courses}>
          <ButtonGroup aria-label="Side">
            {(['white', 'black'] as const).map((s) => (
              <ButtonGroupItem
                key={s}
                active={s === side}
                onClick={() => setParams(s === 'black' ? { side: s } : {}, { replace: true })}
              >
                {s === 'white' ? 'White' : 'Black'}
              </ButtonGroupItem>
            ))}
          </ButtonGroup>
        </SidePage>
      ) : (
        <>
          <PageHeader title="Repertoire" />
          {failed ? <CoursesFailed retry={retry} /> : <Loading />}
        </>
      )}
    </>
  );
}

const Loading = () => (
  <div role="status" aria-label="Loading your repertoire">
    <Skeleton className="h-72 rounded-xl" />
  </div>
);

function SidePage({ side, courses, children }: { side: Side; courses: CourseInfo[]; children: ReactNode }) {
  const now = useNow();
  const chosen = useRepertoire(side);
  const games = useMyOpenings()?.[side];
  const lines = useRepertoireLines(side, courses);
  const slugs = useMemo(() => new Set(courses.map((c) => c.slug)), [courses]);
  const report = useMemo(
    () => chosen && repertoireReport(side, chosen, openingData(), games ?? []),
    [side, chosen, games],
  );
  const [undo, setUndo] = useState<{ id: number; label: string; run?: () => Promise<unknown> }>();
  const change = async (label: string, run: Promise<() => Promise<unknown>>) => {
    const back = await run;
    setUndo((u) => ({ id: (u?.id ?? 0) + 1, label, run: back }));
  };
  const [nothingNew, setNothingNew] = useState(false);
  const fill = () => {
    if (!chosen || !games) return;
    const rows = movesFromGames(side, chosen, openingData(), games, new Date());
    setNothingNew(!rows.length);
    if (rows.length) void change(`${count_(rows.length, 'move')} added from your games`, putMoves(rows));
  };
  const use = (path: string[], san: string) =>
    chosen &&
    void change(
      `${formatSans([san], path.length)} is now your move`,
      putMoves(lineChange(side, chosen, [...path, san], new Date()).rows),
    );

  /** a position of the repertoire on the course board, from this side */
  const position = (path: string[]) => {
    const o = path.length ? openingOf(path, slugs) : undefined;
    const text = path.length ? formatSans(path) : 'First move';
    return o ? (
      <Link to={lineHref(o, { sans: path }, side)} className="text-foreground">
        {text}
      </Link>
    ) : (
      text
    );
  };

  const due = lines?.filter((l) => l.card && isDue(l.card, now)).length ?? 0;
  const fresh = lines?.filter((l) => !l.card).length ?? 0;
  const next = lines && (nextLine(lines, now) ?? [...lines].sort((a, b) => a.due!.localeCompare(b.due!))[0]);
  const left = report?.departures.filter((d) => d.others[0].games >= MIN_LEFT) ?? [];
  const as = side === 'white' ? 'White' : 'Black';
  const fillButton = (first: boolean) => (
    <Button
      variant={first ? 'default' : 'outline'}
      disabled={!games?.length}
      title="Add the move you play most in each position; moves you chose stay"
      onClick={fill}
    >
      Fill from my games
    </Button>
  );

  return (
    <>
      <PageHeader
        title="Repertoire"
        note={nothingNew ? <span role="status">Your games have nothing to add.</span> : undefined}
        end={
          next && (
            <Button asChild>
              <Link to={practiceHref(next, side)}>
                <Icon name="target" />
                {due ? `Practise ${due} due` : fresh ? 'Practise a new line' : 'Practise'}
              </Link>
            </Button>
          )
        }
      >
        {children}
        {report && report.moves > 0 && fillButton(false)}
      </PageHeader>

      {!report || !lines ? (
        <Loading />
      ) : report.moves === 0 ? (
        <Card>
          <EmptyState
            title={chosen?.size ? `Your repertoire for ${as} has no first move` : `No moves chosen for ${as} yet`}
            actions={
              <>
                {fillButton(true)}
                <Button asChild variant="outline">
                  <Link to="/openings/learn">Browse openings</Link>
                </Button>
              </>
            }
          >
            {chosen?.size
              ? `The other ${count_(chosen.size, 'move')} you chose ${chosen.size === 1 ? 'is' : 'are'} kept, and will be used again once a first move leads to ${chosen.size === 1 ? 'it' : 'them'}.`
              : 'Start with the moves you play most, or add lines from the opening trainer and the analysis board.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 min-[1181px]:grid-cols-2">
          <Rows
            title="Replies without a move"
            note={`You have a move for ${report.answered} of ${count_(report.answered + report.gaps.length, 'popular reply', 'popular replies')}`}
            items={report.gaps}
            row={(g) => (
              <li key={g.path.join()} className={ROW}>
                <span className="min-w-0 flex-[1_1_12rem]">
                  {position(g.path)}
                  <span className="block text-xs text-muted-foreground">
                    {[
                      g.reach > 0 && `${share(g.reach)} of club games with your moves`,
                      g.met > 0 &&
                        `met ${games_(g.met)
                          .replace(/^1 game$/, 'once')
                          .replace(/ games$/, ' times')}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {g.suggest && (
                  <Button
                    variant="outline"
                    size="sm"
                    title={`Played by ${g.suggest.share}% of club players`}
                    onClick={() => use(g.path, g.suggest!.san)}
                  >
                    Add {formatSans([g.suggest.san], g.path.length)}
                  </Button>
                )}
              </li>
            )}
          />
          <Rows
            title="Where your games leave it"
            note={
              !games ? 'Reading your games…' : left.length ? count_(left.length, 'position') : 'Nowhere more than once'
            }
            items={left}
            row={(d) => (
              <li key={d.path.join()} className={ROW}>
                <span className="min-w-0 flex-[1_1_12rem]">
                  {position(d.path)}
                  <span className="block text-xs text-muted-foreground">
                    {formatSans([d.others[0].san], d.path.length)} in {d.others[0].games.toLocaleString()} of{' '}
                    {games_(d.games)}, not {formatSans([d.san], d.path.length)}
                  </span>
                </span>
                <Button variant="outline" size="sm" onClick={() => use(d.path, d.others[0].san)}>
                  Use {formatSans([d.others[0].san], d.path.length)}
                </Button>
              </li>
            )}
          />
          <div className="min-w-0 min-[1181px]:col-span-2">
            <Rows
              title="Lines"
              note={`${count_(lines.length, 'line')} · ${count_(report.moves, 'move')}${fresh ? ` · ${fresh.toLocaleString()} not practised yet` : ''}`}
              items={lines}
              row={(l) => (
                <li key={l.sans.join()}>
                  <Link
                    to={practiceHref(l, side)}
                    title="Practise this line"
                    className={cn(ROW, 'items-baseline text-foreground no-underline hover:bg-muted')}
                  >
                    <span className="min-w-0 flex-[1_1_16rem]">
                      {formatSans(l.sans)}
                      <span className="block text-xs text-muted-foreground">{l.name}</span>
                    </span>
                    <span
                      className={cn(
                        'text-xs text-muted-foreground tabular-nums',
                        l.card && isDue(l.card, now) && 'font-semibold text-foreground',
                      )}
                    >
                      {l.card ? dueLabel(l.card, now).replace(/^./, (c) => c.toUpperCase()) : 'New'}
                    </span>
                  </Link>
                </li>
              )}
            />
            <Button
              variant="link"
              className="mt-2 text-muted-foreground"
              onClick={() => void change(`Repertoire for ${as} cleared`, clearSide(side))}
            >
              Clear the repertoire for {as}
            </Button>
          </div>
        </div>
      )}

      {undo?.run && (
        <UndoBar
          key={undo.id}
          label={undo.label}
          onUndo={() => {
            void undo.run?.();
            setUndo(undefined);
          }}
          onDone={() => setUndo(undefined)}
        />
      )}
    </>
  );
}
