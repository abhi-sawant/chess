import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Tile } from '@/components/ui/tile';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { RatingChart } from '../charts/Charts';
import { provisional } from '../puzzles/glicko';
import { todayKey } from '../puzzles/daily';
import { fmtTime } from '../puzzles/stopwatch';
import {
  resultOf,
  useDailyAttempt,
  useDayAttempts,
  useHistory,
  usePuzzleDays,
  usePuzzleProfile,
  useRuns,
  useTriedMine,
  type AttemptResult,
} from '../puzzles/store';
import { useMyPuzzles } from '../puzzles/myPuzzles';
import { RUN_ICON, runHome } from '../puzzles/run';
import {
  MIN_THEME,
  performance,
  ratingChange,
  ratingSeries,
  ratingSteps,
  strengths,
  sumTotals,
  themeStats,
  type StatScope,
  type ThemeStat,
} from '../puzzles/stats';
import { THEME_GROUPS, themeInfo } from '../puzzles/themes';
import type { PuzzleMode, RunMode } from '../puzzles/types';
import OfflineCard from '../puzzles/ui/OfflineCard';
import { StartCard as Start } from '../puzzles/ui/common';
import PuzzlesDue from '../puzzles/ui/PuzzlesDue';
import RatingSteps from '../puzzles/ui/RatingSteps';
import { FilterRow, FiltersPopover, type ActiveFilter } from '../ui/FiltersPopover';
import Icon from '../ui/Icon';
import { count_ } from '../ui/format';
import MiniBoard from '../ui/MiniBoard';
import { Chess } from 'chess.js';

const PERIODS = [
  { k: 1, label: 'Today' },
  { k: 7, label: 'Last 7 days' },
  { k: 30, label: 'Last 30 days' },
  { k: 90, label: 'Last 90 days' },
  { k: 0, label: 'All time' },
];
const SCOPE_LABEL: Record<StatScope, string> = { rated: 'Rated training', all: 'All puzzles' };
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

/** The first of the last `n` local days. */
const firstDay = (n: number) => {
  const d = new Date();
  return todayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n + 1));
};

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
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.theme}>
                  <td className="left c-main max-sm:col-span-full">
                    <Link to={`/puzzles/train/${r.theme}`} title="Train this theme" className="inline-block py-1">
                      {themeInfo(r.theme).name}
                    </Link>
                  </td>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** Where to go from here. */
function StartRow() {
  const profile = usePuzzleProfile();
  const daily = useDailyAttempt();
  const { puzzles: mine } = useMyPuzzles();
  const tried = useTriedMine();
  const runs = useRuns();
  const left = mine && tried && mine.filter((p) => !tried.has(p.id)).length;
  const best = (modes: RunMode[]) => {
    if (!runs) return undefined;
    const scores = runs.filter((r) => modes.includes(r.mode)).map((r) => r.score);
    if (!scores.length) return 'Not played yet';
    return Math.max(...scores) ? `Best ${Math.max(...scores)}` : 'No score yet';
  };
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3 sm:grid-cols-3 min-[87.5rem]:grid-cols-6">
      <Start
        to="/puzzles/train"
        icon="puzzle"
        title="Train"
        note={profile && (profile.games ? `Around ${Math.round(profile.rating)}` : 'Matched to your level')}
      />
      <Start to="/puzzles/daily" icon="calendar" title="Daily" note={daily ? 'Done today' : 'Not solved yet'} />
      <Start
        to="/puzzles/train/mine"
        icon="retry"
        title="My games"
        note={
          left === undefined
            ? undefined
            : mine!.length
              ? `${left.toLocaleString()} left to try`
              : 'Needs reviewed games'
        }
      />
      <Start to={runHome('storm')} icon={RUN_ICON.storm} title="Storm" note={best(['storm'])} />
      <Start to={runHome('streak')} icon={RUN_ICON.streak} title="Streak" note={best(['streak'])} />
      <Start to={runHome('rush3')} icon={RUN_ICON.rush3} title="Rush" note={best(['rush3', 'rush5', 'survival'])} />
    </div>
  );
}

export default function PuzzleDashboard() {
  const [days, setDays] = useState(30);
  const [scope, setScope] = useState<StatScope>('rated');
  const all = usePuzzleDays();
  const profile = usePuzzleProfile();
  const period = useMemo(() => {
    const from = days ? firstDay(days) : '';
    return (all ?? []).filter((d) => d.day >= from);
  }, [all, days]);
  const totals = useMemo(() => sumTotals(period.map((d) => d[scope])), [period, scope]);
  const themes = useMemo(() => themeStats(totals).filter((t) => !NOT_SKILLS.has(t.theme)), [totals]);
  const { weak, strong } = useMemo(() => strengths(themes), [themes]);
  const change = ratingChange(period);
  const perf = performance(totals);
  const series = useMemo(() => ratingSeries(all ?? []), [all]);
  const oneDay = useDayAttempts(series.length === 1 ? series[0].date : undefined);
  const steps = useMemo(() => ratingSteps(oneDay ?? []), [oneDay]);

  return (
    <>
      <PageHeader
        title="Puzzles"
        note={`${PERIODS.find((p) => p.k === days)!.label} · ${SCOPE_LABEL[scope]}`}
        end={
          <FiltersPopover>
            <FilterRow label="Puzzles counted">
              <Select value={scope} onValueChange={(v) => setScope(v as StatScope)}>
                <SelectTrigger aria-label="Puzzles counted">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(SCOPE_LABEL).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterRow>
            <FilterRow label="Period">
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
            </FilterRow>
          </FiltersPopover>
        }
      />
      <PuzzlesDue old />
      <StartRow />
      <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 max-sm:grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] max-sm:gap-3 min-[961px]:max-[1124px]:grid-cols-2 min-[961px]:max-[60rem]:grid-cols-2">
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="trophy" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Puzzle rating</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
              {profile ? Math.round(profile.rating) : '–'}
              {profile && provisional(profile) ? '?' : ''}
            </div>
            <em
              className={cn(
                'block text-xs font-medium not-italic',
                change > 0 ? 'text-ok' : change < 0 ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              {change > 0 ? '+' : ''}
              {change} this period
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
              {totals.played.toLocaleString()}
            </div>
            <em className="block text-xs font-medium text-muted-foreground not-italic">
              {totals.solved.toLocaleString()} solved
            </em>
          </div>
        </Card>
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="target" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Solved cleanly</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
              {totals.played ? `${Math.round((totals.solved / totals.played) * 100)}%` : '–'}
            </div>
            <em className="block text-xs font-medium text-muted-foreground not-italic">no hints, first try</em>
          </div>
        </Card>
        <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
          <Tile size="xl" tone="soft" className="max-sm:size-9.5">
            <Icon name="bars" />
          </Tile>
          <div>
            <small className="block text-xs font-medium text-muted-foreground">Performance</small>
            <div className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">{perf ?? '–'}</div>
            <em className="block text-xs font-medium text-muted-foreground not-italic">by your results</em>
          </div>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <h2>Puzzle rating</h2>
          <p>{series.length > 1 ? 'At the end of each day, all time' : 'After each rated puzzle'}</p>
        </CardHeader>
        {series.length > 1 ? (
          <RatingChart data={series} label="Puzzle" height={220} />
        ) : steps.length > 1 ? (
          <RatingSteps ratings={steps} />
        ) : (
          <p className="text-sm text-muted-foreground">Your rating shows here from the first rated puzzle.</p>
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
      <OfflineCard />
    </>
  );
}

const MODE_LABEL: Record<PuzzleMode, string> = {
  rated: 'Rated',
  casual: 'Unrated',
  storm: 'Storm',
  streak: 'Streak',
  rush: 'Rush',
  mine: 'My games',
  daily: 'Daily',
  review: 'Review',
  set: 'Set',
};

const RESULT = {
  solved: { label: 'Solved', variant: 'win' },
  hint: { label: 'With hint', variant: 'draw' },
  failed: { label: 'Missed', variant: 'loss' },
} as const;
function afterSetup(fen: string, uci: string): string {
  try {
    const c = new Chess(fen);
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return c.fen();
  } catch {
    return fen;
  }
}

const PAGE = 60;

export function PuzzleHistory() {
  const [result, setResult] = useState<AttemptResult | 'all'>('all');
  const [mode, setMode] = useState<PuzzleMode | 'all'>('all');
  const [theme, setTheme] = useState('all');
  const [saved, setSaved] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const days = usePuzzleDays();
  // the themes met so far, by group
  const met = useMemo(() => new Set((days ?? []).flatMap((d) => Object.keys(d.all.themes))), [days]);
  const found = useHistory(
    {
      result: result === 'all' ? undefined : result,
      mode: mode === 'all' ? undefined : mode,
      theme: theme === 'all' ? undefined : theme,
      saved,
    },
    limit + 1,
  );
  // the last rows stay up while a longer list or other filters are read
  const [last, setLast] = useState(found);
  if (found && found !== last) setLast(found);
  const rows = found ?? last;
  const filtered = result !== 'all' || mode !== 'all' || theme !== 'all' || saved;
  const reset = () => {
    setResult('all');
    setMode('all');
    setTheme('all');
    setSaved(false);
    setLimit(PAGE);
  };
  const played = (days ?? []).reduce((n, d) => n + d.all.played, 0);
  // any change of filter starts the list at its top again
  const pick = <T,>(set: (v: T) => void, v: T) => {
    set(v);
    setLimit(PAGE);
  };
  const themeList = THEME_GROUPS.flatMap((g) => g.themes);
  const active: (ActiveFilter | false)[] = [
    saved && { text: 'Saved', clear: () => pick(setSaved, false) },
    result !== 'all' && { text: RESULT[result].label, clear: () => pick(setResult, 'all') },
    mode !== 'all' && { text: MODE_LABEL[mode], clear: () => pick(setMode, 'all') },
    theme !== 'all' && { text: themeInfo(theme).name, clear: () => pick(setTheme, 'all') },
  ];
  return (
    <>
      <PageHeader
        title="Puzzles"
        end={
          <FiltersPopover active={active.filter((a) => !!a)} onClear={reset}>
            <FilterRow label="Result">
              <Select value={result} onValueChange={(v) => pick(setResult, v as typeof result)}>
                <SelectTrigger aria-label="Result">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All results</SelectItem>
                  <SelectItem value="solved">Solved</SelectItem>
                  <SelectItem value="hint">With hint</SelectItem>
                  <SelectItem value="failed">Missed</SelectItem>
                </SelectContent>
              </Select>
            </FilterRow>
            <FilterRow label="Mode">
              <Select value={mode} onValueChange={(v) => pick(setMode, v as typeof mode)}>
                <SelectTrigger aria-label="Mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All modes</SelectItem>
                  {Object.entries(MODE_LABEL).map(([k, label]) => (
                    <SelectItem key={k} value={k}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FilterRow>
            <FilterRow label="Theme" className="col-span-2">
              <Select value={theme} onValueChange={(v) => pick(setTheme, v)}>
                <SelectTrigger aria-label="Theme">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All themes</SelectItem>
                  {themeList
                    .filter((t) => met.has(t.key) || t.key === theme)
                    .map((t) => (
                      <SelectItem key={t.key} value={t.key}>
                        {t.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </FilterRow>
            <label className="col-span-2 flex min-h-8 cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={saved} onCheckedChange={(on) => pick(setSaved, on === true)} />
              Saved puzzles only
            </label>
          </FiltersPopover>
        }
      />
      {rows && !rows.length && (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title={filtered ? 'No puzzles match these filters' : 'No puzzles played yet'}
            className="max-sm:p-4"
            actions={
              filtered ? (
                <Button variant="outline" onClick={reset}>
                  Clear filters
                </Button>
              ) : (
                <Button asChild>
                  <Link to="/puzzles/train">Solve a puzzle</Link>
                </Button>
              )
            }
          >
            {saved && 'Save a puzzle after playing it to find it here.'}
          </EmptyState>
        </Card>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3.5 max-sm:grid-cols-2 max-sm:gap-2.5">
        {rows?.slice(0, limit).map((a) => {
          const fen = afterSetup(a.fen, a.firstMove);
          const result = RESULT[resultOf(a)];
          const delta =
            a.ratingAfter !== undefined && a.ratingBefore !== undefined ? a.ratingAfter - a.ratingBefore : undefined;
          return (
            <Link
              key={a.id}
              to={`/puzzles/p/${a.puzzleId}?r=${a.puzzleRating}`}
              className="grid gap-2 content-start rounded-2xl border border-border bg-card p-3 text-card-foreground max-sm:p-2 no-underline shadow-card hover:border-primary [&_.mini]:aspect-square [&_.mini]:h-auto [&_.mini]:w-full"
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
                {new Date(a.at).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: new Date(a.at).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
                })}
                {a.ms > 0 && ` · ${fmtTime(a.ms)}`}
              </small>
            </Link>
          );
        })}
      </div>
      {rows && rows.length > limit && (
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {!filtered && (
            <span className="text-sm text-muted-foreground">
              {limit} of {count_(played, 'puzzle')}
            </span>
          )}
          <Button variant="outline" onClick={() => setLimit((l) => l + PAGE)}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}
