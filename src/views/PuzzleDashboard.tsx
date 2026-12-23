import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Tile } from '@/components/ui/tile';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { RatingChart } from '../charts/Charts';
import { provisional } from '../puzzles/glicko';
import { useAttempts, usePuzzleProfile } from '../puzzles/store';
import {
  MIN_THEME,
  inScope,
  ratingSeries,
  strengths,
  summary,
  themeStats,
  type StatScope,
  type ThemeStat,
} from '../puzzles/stats';
import { themeInfo } from '../puzzles/themes';
import type { PuzzleAttempt } from '../puzzles/types';
import { PUZZLE_HEADER, PuzzleNav } from '../puzzles/ui/common';
import Icon from '../ui/Icon';
import MiniBoard from '../ui/MiniBoard';
import { Chess } from 'chess.js';

const PERIODS = [
  { k: 1, label: 'Day' },
  { k: 7, label: 'Week' },
  { k: 30, label: 'Month' },
  { k: 90, label: '3 months' },
  { k: 0, label: 'All time' },
];
/** Tags that describe length/goal/origin rather than a skill. */
const NOT_SKILLS = new Set([
  'oneMove',
  'short',
  'long',
  'veryLong',
  'master',
  'masterVsMaster',
  'superGM',
  'mine',
  'equality',
  'advantage',
  'crushing',
  'mistake',
  'miss',
  'blunder',
]);

const sinceDays = (d: number) => (d ? new Date(Date.now() - d * 86_400_000).toISOString() : undefined);

function ThemeTable({ title, rows, empty }: { title: string; rows: ThemeStat[]; empty: string }) {
  return (
    <Card flush>
      <CardHeader>
        <h2>{title}</h2>
      </CardHeader>
      {!rows.length ? (
        <p className="px-5 pb-4.5 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="tw">
          <table className="cards trio">
            <thead>
              <tr>
                <th className="left">Theme</th>
                <th>Played</th>
                <th>Solved</th>
                <th title="Compared with the score expected from the puzzles' ratings and your own">vs expected</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.theme}>
                  <td className="left c-main">{themeInfo(r.theme).name}</td>
                  <td className="c-stat" data-label="Played">
                    {r.played}
                  </td>
                  <td className="c-stat c-bar" data-label="Solved">
                    <span className="prog">
                      <span className="tr">
                        <i className={r.pct < 50 ? 'low' : ''} style={{ width: `${r.pct}%` }} />
                      </span>
                      {r.pct}%
                    </span>
                  </td>
                  <td className="c-stat" data-label="vs expected">
                    {r.played < MIN_THEME ? (
                      <span className="text-muted-foreground" title={`Needs ${MIN_THEME} puzzles`}>
                        —
                      </span>
                    ) : (
                      <b title={`Expected ${r.expPct}%`}>
                        {r.diff > 0 ? '+' : r.diff < 0 ? '−' : ''}
                        {Math.abs(r.diff)}
                      </b>
                    )}
                  </td>
                  <td className="c-end">
                    <Link to={`/puzzles/train/${r.theme}`}>Train</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function PuzzleDashboard() {
  const [days, setDays] = useState(30);
  const since = useMemo(() => sinceDays(days), [days]);
  const [scope, setScope] = useState<StatScope>('rated');
  const period = useAttempts(since);
  const attempts = useMemo(() => inScope(period ?? [], scope), [period, scope]);
  const all = useAttempts();
  const profile = usePuzzleProfile();
  const s = useMemo(() => summary(attempts), [attempts]);
  const rating = profile?.rating;
  const themes = useMemo(
    () => themeStats(attempts, rating).filter((t) => !NOT_SKILLS.has(t.theme)),
    [attempts, rating],
  );
  const { weak, strong } = useMemo(() => strengths(themes), [themes]);
  const series = useMemo(() => ratingSeries(all ?? []), [all]);

  return (
    <>
      <PageHeader
        title="Puzzles"
        className={PUZZLE_HEADER}
        end={
          <>
            <Select value={scope} onValueChange={(v) => setScope(v as StatScope)}>
              <SelectTrigger aria-label="Puzzles counted">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="rated">Rated training</SelectItem>
                <SelectItem value="all">All puzzles</SelectItem>
              </SelectContent>
            </Select>
            <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
              <SelectTrigger aria-label="Period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIODS.map((p) => (
                  <SelectItem key={p.k} value={String(p.k)}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      >
        <PuzzleNav />
      </PageHeader>
      <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 min-[961px]:max-[1124px]:grid-cols-2 max-sm:gap-3">
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="trophy" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Puzzle rating</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
              {profile ? Math.round(profile.rating) : '—'}
              {profile && provisional(profile) ? '?' : ''}
            </div>
            <em
              className={cn(
                'block text-xs font-medium not-italic',
                s.change > 0 ? 'text-ok' : s.change < 0 ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              {s.change > 0 ? '+' : ''}
              {s.change} this period
            </em>
          </div>
        </Card>
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="puzzle" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Puzzles played</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
              {s.played.toLocaleString()}
            </div>
            <em className="block text-xs font-medium text-muted-foreground not-italic">
              {s.solved.toLocaleString()} solved
            </em>
          </div>
        </Card>
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="target" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Solved cleanly</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">{s.pct}%</div>
            <em className="block text-xs font-medium text-muted-foreground not-italic">no hints, first try</em>
          </div>
        </Card>
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="bars" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Performance</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">{s.perf ?? '—'}</div>
            <em className="block text-xs font-medium text-muted-foreground not-italic">
              rating of the puzzles you solve
            </em>
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <h2>Puzzle rating</h2>
          <p>Last rated result of each day, all time</p>
        </CardHeader>
        {series.length > 1 ? (
          <RatingChart data={series} label="Puzzle" height={220} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Solve rated puzzles on a few different days to see your rating over time.
          </p>
        )}
      </Card>
      <div className="grid2">
        <ThemeTable
          title="Improvement areas"
          rows={weak}
          empty={`Nothing stands out. A theme shows up here after ${MIN_THEME} or more puzzles with clearly fewer solved than expected.`}
        />
        <ThemeTable
          title="Strengths"
          rows={strong}
          empty={`Nothing stands out. A theme shows up here after ${MIN_THEME} or more puzzles with clearly more solved than expected.`}
        />
      </div>
      <ThemeTable
        title="All themes this period"
        rows={themes}
        empty={scope === 'rated' ? 'No rated puzzles in this period.' : 'No puzzles played in this period.'}
      />
    </>
  );
}

const MODE_LABEL: Record<PuzzleAttempt['mode'], string> = {
  rated: 'Rated',
  casual: 'Casual',
  storm: 'Storm',
  streak: 'Streak',
  rush: 'Rush',
  mine: 'My games',
  daily: 'Daily',
};

type Result = 'solved' | 'hint' | 'failed';
const RESULT = {
  solved: { label: 'Solved', variant: 'win' },
  hint: { label: 'With hint', variant: 'draw' },
  failed: { label: 'Failed', variant: 'loss' },
} as const;
/** Solved with a hint doesn't count as solved, but it isn't a wrong move either. */
const resultOf = (a: PuzzleAttempt): Result => (!a.solved ? 'failed' : a.hinted ? 'hint' : 'solved');

function afterSetup(fen: string, uci: string): string {
  try {
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.fen();
  } catch {
    return fen;
  }
}

export function PuzzleHistory() {
  const attempts = useAttempts();
  const [filter, setFilter] = useState<Result | 'all'>('all');
  const [limit, setLimit] = useState(60);
  const rows = (attempts ?? []).filter((a) => filter === 'all' || filter === resultOf(a));
  return (
    <>
      <PageHeader
        title="Puzzles"
        className={PUZZLE_HEADER}
        end={
          <>
            <span className="text-xs text-muted-foreground min-[961px]:max-[1400px]:hidden">
              {rows.length.toLocaleString()} puzzles
            </span>
            <Select value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
              <SelectTrigger aria-label="Result">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All results</SelectItem>
                <SelectItem value="solved">Solved</SelectItem>
                <SelectItem value="hint">With hint</SelectItem>
                <SelectItem value="failed">Failed</SelectItem>
              </SelectContent>
            </Select>
          </>
        }
      >
        <PuzzleNav />
      </PageHeader>
      {attempts && !rows.length && (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="Nothing here yet"
            className="max-sm:p-4"
            actions={
              <Button asChild>
                <Link to="/puzzles/train">Solve a puzzle</Link>
              </Button>
            }
          />
        </Card>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3.5">
        {rows.slice(0, limit).map((a) => {
          const fen = afterSetup(a.fen, a.firstMove);
          const result = RESULT[resultOf(a)];
          const delta =
            a.ratingAfter !== undefined && a.ratingBefore !== undefined ? a.ratingAfter - a.ratingBefore : undefined;
          return (
            <Link
              key={a.id}
              to={`/puzzles/p/${a.puzzleId}?r=${a.puzzleRating}`}
              className="grid gap-2 rounded-2xl border border-border bg-card p-3 text-card-foreground no-underline shadow-card hover:border-primary [&_.mini]:aspect-square [&_.mini]:h-auto [&_.mini]:w-full"
            >
              <MiniBoard
                fen={fen}
                flip={fen.split(' ')[1] === 'b'}
                from={a.firstMove.slice(0, 2)}
                to={a.firstMove.slice(2, 4)}
              />
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <Badge variant={result.variant}>{result.label}</Badge>
                <span className="text-xs text-muted-foreground">
                  {a.puzzleRating}
                  {delta !== undefined ? ` · ${delta >= 0 ? '+' : ''}${delta}` : ''}
                </span>
              </div>
              <small className="text-xs text-muted-foreground">
                {MODE_LABEL[a.mode]} ·{' '}
                {new Date(a.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
              </small>
            </Link>
          );
        })}
      </div>
      {rows.length > limit && (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Button variant="outline" onClick={() => setLimit((l) => l + 60)}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}
