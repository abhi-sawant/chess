import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card, CardHeader } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/page-header';
import { dayLabel } from '../import/dates';
import { requestSet } from '../puzzles/client';
import type { PuzzleMeta } from '../puzzles/codec';
import { DIFFICULTIES, difficultyOffset, usePuzzlePrefs, type Difficulty } from '../puzzles/prefs';
import { cycleStats, leftInCycle, openCycle, SET_SIZES } from '../puzzles/sets';
import { fmtTime } from '../puzzles/stopwatch';
import { createSet, deleteSet, puzzleStore, saveSetResult, usePuzzleProfile, useSet, useSets } from '../puzzles/store';
import { angleLabel, groupsFor } from '../puzzles/themes';
import type { PuzzleSet, SetResult } from '../puzzles/types';
import { NotInstalled, PuzzleHead } from '../puzzles/ui/common';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { loadProblem } from '../puzzles/ui/loadProblem';
import Trainer from '../puzzles/ui/Trainer';
import { count_ } from '../ui/format';
import Icon from '../ui/Icon';

const nameOf = (s: PuzzleSet) => `${count_(s.puzzles.length, 'puzzle')}, ${angleLabel(s.angle).toLowerCase()}`;

/** How far a set is, in a few words. */
function progressOf(s: PuzzleSet): string {
  const open = openCycle(s);
  if (open) return `Cycle ${s.cycles.length}: ${open.results.length} of ${s.puzzles.length}`;
  const last = s.cycles.at(-1);
  return last ? `${count_(s.cycles.length, 'cycle')}, the last ${cycleStats(s, last).pct}% solved` : 'Not started';
}

/** /puzzles/sets: the sets, and making a new one. */
export default function PuzzleSets() {
  const sets = useSets();
  const meta = usePuzzleMeta();
  return (
    <>
      <PuzzleHead title="Puzzle sets" sub="Solve the same puzzles again and again, each time faster. Unrated" />
      {meta === null && !sets?.length ? <NotInstalled /> : meta && <NewSet meta={meta} />}
      {!!sets?.length && (
        <Card flush>
          <CardHeader>
            <h2>Your sets</h2>
          </CardHeader>
          <ul className="m-0 list-none p-0">
            {sets.map((s) => (
              <li key={s.id} className="border-t border-border">
                <Link
                  to={`/puzzles/sets/${s.id}`}
                  className="flex items-center gap-3 px-5 py-3 text-foreground no-underline hover:bg-muted"
                >
                  <span className="min-w-0 flex-1">
                    <b className="block font-semibold">{nameOf(s)}</b>
                    <small className="block text-xs text-muted-foreground">
                      Around {s.target} · made {dayLabel({ playedAt: s.createdAt })}
                    </small>
                  </span>
                  <span className="text-right text-sm text-muted-foreground">{progressOf(s)}</span>
                  <Icon name="chevron" size="sm" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function NewSet({ meta }: { meta: PuzzleMeta }) {
  const navigate = useNavigate();
  const profile = usePuzzleProfile();
  const [prefs] = usePuzzlePrefs();
  const [size, setSize] = useState<number>(50);
  const [picked, setPicked] = useState<Difficulty>();
  const [angle, setAngle] = useState('mix');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const difficulty = picked ?? prefs.difficulty;
  const target = Math.round((profile?.rating ?? 1500) + difficultyOffset(difficulty));
  const themes = useMemo(
    () =>
      groupsFor(meta.themes)
        .flatMap((g) => g.themes)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [meta],
  );
  const create = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const puzzles = await requestSet({ angle, target, count: size, exclude: await puzzleStore.seenIds() });
      if (puzzles.length) void navigate(`/puzzles/sets/${await createSet(puzzles, angle, target)}`);
      else setError('No new puzzles of this kind are left near this rating.');
    } catch (e) {
      setError(loadProblem(e, "Couldn't load the puzzles. Check your connection, then try again."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <h2>New set</h2>
      </CardHeader>
      <div className="setting">
        <div>
          <b>Puzzles</b>
        </div>
        <ButtonGroup aria-label="Puzzles" className="flex-nowrap">
          {SET_SIZES.map((n) => (
            <ButtonGroupItem key={n} active={size === n} onClick={() => setSize(n)}>
              {n}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
      </div>
      <div className="setting">
        <div>
          <b>Difficulty</b>
          <small>Around {target}. Easier ones work best for repeating</small>
        </div>
        <Select value={difficulty} onValueChange={(v) => setPicked(v as Difficulty)}>
          <SelectTrigger aria-label="Difficulty">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DIFFICULTIES.map((d) => (
              <SelectItem key={d.k} value={d.k}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="setting">
        <div>
          <b>Theme</b>
        </div>
        <Select value={angle} onValueChange={setAngle}>
          <SelectTrigger aria-label="Theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="mix">{angleLabel('mix')}</SelectItem>
            {themes.map((t) => (
              <SelectItem key={t.key} value={t.key}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        <Button onClick={() => void create()} disabled={busy || !profile}>
          {busy && <Spinner />}
          Create set
        </Button>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

/** /puzzles/sets/:id: its cycles; `?go=1` plays the open one, or starts the next. */
export function PuzzleSetPage() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const set = useSet(id);
  const go = search.get('go') === '1';
  return (
    <>
      <PuzzleHead title="Puzzle set" sub={set ? `${nameOf(set)}, around ${set.target}` : undefined} />
      {set === null ? (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="Set not found"
            className="max-sm:p-4"
            actions={
              <Button asChild>
                <Link to="/puzzles/sets">All sets</Link>
              </Button>
            }
          >
            It was deleted, or made on another device that hasn&apos;t synced yet.
          </EmptyState>
        </Card>
      ) : (
        set && (go ? <Session key={set.id} set={set} /> : <Cycles set={set} />)
      )}
    </>
  );
}

function Session({ set }: { set: PuzzleSet }) {
  /** fixed when the session starts: every puzzle played changes the set */
  const [queue] = useState(() => {
    const cycle = openCycle(set) ? set.cycles.length - 1 : set.cycles.length;
    const items = leftInCycle(set);
    return {
      items: items.map((p) => ({ id: p.id, rating: p.rating, puzzle: p })),
      from: set.puzzles.length - items.length,
      back: { to: `/puzzles/sets/${set.id}`, label: 'Back to the set' },
      onScore: (id: string, r: SetResult) => void saveSetResult(set.id, cycle, id, r),
      onTime: (id: string, ms: number) => void saveSetResult(set.id, cycle, id, { ms }),
    };
  });
  return <Trainer angle="mix" fixedMode="set" queue={queue} titled />;
}

function Cycles({ set }: { set: PuzzleSet }) {
  const navigate = useNavigate();
  const open = openCycle(set);
  const remove = () => {
    if (!window.confirm('Delete this set and the results of its cycles?')) return;
    void deleteSet(set.id).then(() => navigate('/puzzles/sets'));
  };
  return (
    <>
      <Card className="flex flex-wrap items-center gap-2.5">
        <p className="min-w-0 flex-1 basis-48 text-sm text-muted-foreground">
          {open
            ? progressOf(set)
            : set.cycles.length
              ? 'Try to be faster this time, with fewer misses.'
              : 'Not started'}
        </p>
        <Button asChild>
          <Link to={`/puzzles/sets/${set.id}?go=1`}>
            {open ? 'Continue' : 'Start'} cycle {set.cycles.length + (open ? 0 : 1)}
          </Link>
        </Button>
        <Button variant="danger" onClick={remove}>
          Delete set
        </Button>
      </Card>
      {set.cycles.length > 0 && (
        <Card flush>
          <CardHeader>
            <h2>Cycles</h2>
          </CardHeader>
          <div className="tw">
            <table>
              <thead>
                <tr>
                  <th className="left">Cycle</th>
                  <th>Solved</th>
                  <th>Time</th>
                  <th>Per puzzle</th>
                </tr>
              </thead>
              <tbody>
                {set.cycles
                  .map((c, i) => ({ n: i + 1, at: c.at, ...cycleStats(set, c) }))
                  .reverse()
                  .map((c) => (
                    <tr key={c.n}>
                      <td className="left">
                        <b className="font-semibold">{c.n}</b>{' '}
                        <small className="block text-xs text-muted-foreground">{dayLabel({ playedAt: c.at })}</small>
                      </td>
                      <td>
                        {c.pct}%
                        {!c.done && (
                          <Badge variant="tag" className="ml-1.5">
                            {c.played} played
                          </Badge>
                        )}
                      </td>
                      <td>{fmtTime(c.ms)}</td>
                      <td>{c.played ? fmtTime(c.ms / c.played) : '–'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
