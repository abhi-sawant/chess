import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import {
  cancelOffline,
  downloadOffline,
  megabytes,
  offlineFiles,
  removeOffline,
  sizeOf,
  useOffline,
} from '../puzzles/offline';
import type { PuzzleMeta } from '../puzzles/codec';
import { difficultyOffset, usePuzzlePrefs } from '../puzzles/prefs';
import { loadTally } from '../puzzles/spot';
import { usePuzzleProfile, useSets } from '../puzzles/store';
import { PuzzleHead, StartCard } from '../puzzles/ui/common';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { count_ } from '../ui/format';
import Icon from '../ui/Icon';

/** /puzzles/more: the exercises without a tab of their own, and the puzzles kept on this device. */
export default function PuzzleMore() {
  const sets = useSets();
  const meta = usePuzzleMeta();
  const [tally] = useState(loadTally);
  return (
    <>
      <PuzzleHead />
      <div className="grid gap-3 sm:grid-cols-3">
        <StartCard to="/puzzles/guess" icon="target" title="Guess the move" note="Through a game you reviewed" />
        <StartCard
          to="/puzzles/spot"
          icon="search"
          title="Find the blunder"
          note={tally.total ? `${tally.right} of ${tally.total} found` : 'In a few moves of your games'}
        />
        <StartCard
          to="/puzzles/sets"
          icon="layers"
          title="Puzzle sets"
          note={sets?.length ? count_(sets.length, 'set') : 'The same puzzles again, faster'}
        />
      </div>
      {meta && <Offline meta={meta} />}
    </>
  );
}

function Offline({ meta }: { meta: PuzzleMeta }) {
  const { saved, progress, error } = useOffline();
  const profile = usePuzzleProfile();
  const [prefs] = usePuzzlePrefs();
  if (!saved || !profile) return null;
  const target = profile.rating + difficultyOffset(prefs.difficulty);
  const here = meta.shards.filter((s) => saved.has(s.file));
  const puzzles = here.reduce((n, s) => n + s.count, 0);
  const missing = offlineFiles(meta, profile.rating, target, saved);
  const pct = progress?.of ? Math.round((progress.done / progress.of) * 100) : 0;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
        <Tile size="lg" tone={missing.length ? 'muted' : 'ok'}>
          <Icon name={missing.length ? 'import' : 'check'} />
        </Tile>
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-base">Keep puzzles for offline use</h2>
          <p className="text-sm text-muted-foreground">
            {puzzles
              ? `${puzzles.toLocaleString()} puzzles on this device, about ${megabytes(sizeOf(here))} MB. `
              : 'Training, Storm, Streak and Rush then work without a connection. '}
            {missing.length
              ? puzzles > 0 && 'The download adds what is missing around your rating.'
              : 'Training, Storm, Streak and Rush work without a connection; the daily puzzle may need one.'}
          </p>
        </div>
        {progress ? (
          <Button variant="outline" onClick={cancelOffline}>
            Cancel
          </Button>
        ) : (
          <>
            {missing.length > 0 && (
              <Button onClick={() => void downloadOffline(profile.rating, target)}>
                Download, about {megabytes(sizeOf(missing))} MB
              </Button>
            )}
            {puzzles > 0 && (
              <Button variant="outline" onClick={() => void removeOffline()}>
                Remove
              </Button>
            )}
          </>
        )}
      </div>
      {progress && (
        <div className="mt-3 flex items-center gap-3">
          <div
            className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Download progress"
          >
            <i className="block h-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
          </div>
          <span className="text-sm text-muted-foreground tabular-nums">
            {Math.round(progress.done / 1e6)} of {megabytes(progress.of)} MB
          </span>
        </div>
      )}
      {error && (
        <p className="mt-2.5 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
    </Card>
  );
}
