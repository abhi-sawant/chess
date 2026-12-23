import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import { cn } from '@/lib/utils';
import Icon from '../../ui/Icon';
import { usePuzzlePrefs } from '../prefs';
import { RUN_ICON, RUNS, runHome, runPath } from '../run';
import { useRuns } from '../store';
import type { PuzzleRun } from '../types';

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-muted px-3.5 py-3 max-sm:flex-auto max-sm:px-2.5">
      <small className="text-xs text-muted-foreground">{label}</small>
      <b className="my-1 block text-xl leading-[1.1] font-bold tracking-tight">{value}</b>
    </div>
  );
}

/** A saved run: its numbers and every puzzle in it. Also what a run ends on. */
export default function RunResult({ run, note }: { run: PuzzleRun; note?: string }) {
  const cfg = RUNS[run.mode];
  const history = useRuns(run.mode);
  const [, setPrefs] = usePuzzlePrefs();
  const before = (history ?? []).filter((r) => r.at < run.at).reduce((b, r) => Math.max(b, r.score), 0);
  const best = (history ?? []).reduce((b, r) => Math.max(b, r.score), run.score);
  const tried = run.moves + run.errors;
  const missed = run.puzzles.filter((p) => !p.solved).length;
  const start = () => {
    if (run.mode !== 'storm' && run.mode !== 'streak') setPrefs({ rushMode: run.mode });
  };
  return (
    <div className="grid2">
      <Card>
        <div className="flex items-center gap-3">
          <Tile tone="soft">
            <Icon name={RUN_ICON[run.mode]} />
          </Tile>
          <div>
            <b className="block font-semibold">{cfg.label}</b>
            <small className="block text-xs text-muted-foreground">
              {new Date(run.at).toLocaleString(undefined, {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
              {' · '}
              {run.open
                ? 'not finished'
                : history && run.score > before
                  ? 'new personal best!'
                  : `personal best ${best}`}
            </small>
          </div>
        </div>
        <div className="my-3 text-5xl leading-none font-bold tracking-tight max-sm:text-4xl">
          {run.score}
          <small className="ml-2 text-sm font-medium tracking-normal text-muted-foreground">
            {run.score === 1 ? 'puzzle solved' : 'puzzles solved'}
          </small>
        </div>
        <div className="my-2.5 grid grid-cols-3 gap-3 max-sm:flex max-sm:flex-wrap max-sm:gap-2">
          <Stat label="Moves" value={run.moves} />
          <Stat label="Accuracy" value={tried ? `${Math.round((run.moves / tried) * 100)}%` : '—'} />
          <Stat label="Mistakes" value={run.errors} />
          {cfg.combo && <Stat label="Best combo" value={run.bestCombo} />}
          <Stat label="Highest solved" value={run.highest || '—'} />
          <Stat
            label="Time per puzzle"
            value={run.puzzles.length ? `${(run.ms / 1000 / run.puzzles.length).toFixed(1)}s` : '—'}
          />
        </div>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2.5">
          {run.open ? (
            <Button asChild>
              <Link to={runHome(run.mode)} onClick={start}>
                <Icon name="play" />
                Resume this run
              </Link>
            </Button>
          ) : (
            <Button asChild>
              <Link to={runHome(run.mode)} state={{ start: true }} onClick={start}>
                <Icon name="retry" />
                Play again
              </Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to={runHome(run.mode)} onClick={start}>
              All runs
            </Link>
          </Button>
        </div>
      </Card>
      <Card>
        <h2>Puzzles in this run</h2>
        {run.puzzles.length ? (
          <>
            <p className="mb-2.5 text-sm text-muted-foreground">Open one to replay it at your own pace.</p>
            <RunPuzzles puzzles={run.puzzles} linked />
            {missed > 0 && (
              <Button asChild variant="outline" className="mt-4">
                <Link to={`${runPath(run)}?missed=1`}>
                  <Icon name="puzzle" />
                  {missed === 1 ? 'Go to the missed puzzle' : `Go through ${missed} missed puzzles`}
                </Link>
              </Button>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No puzzles were played.</p>
        )}
      </Card>
    </div>
  );
}

/** The puzzles of a run as small solved / missed pills. */
export function RunPuzzles({ puzzles, linked }: { puzzles: PuzzleRun['puzzles']; linked?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {puzzles.map((p, i) => {
        const className = cn(
          'inline-flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1.5 text-xs font-semibold no-underline',
          p.solved ? 'bg-ok/15 text-ok' : 'bg-destructive/15 text-destructive',
        );
        const content = (
          <>
            <Icon name={p.solved ? 'check' : 'x'} size="sm" />
            {p.rating}
          </>
        );
        const title = p.solved ? 'Solved' : 'Missed';
        return linked ? (
          <Link key={i} to={`/puzzles/p/${p.id}?r=${p.rating}`} className={className} title={title}>
            {content}
          </Link>
        ) : (
          <span key={i} className={className} title={title}>
            {content}
          </span>
        );
      })}
    </div>
  );
}
