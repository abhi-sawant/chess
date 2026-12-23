import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ImportSummary } from '../import/importer';
import { importRunner, useImport } from '../import/runner';
import { cn } from '@/lib/utils';
import { KeepDataNote } from './BackupCard';
import { ReviewNewLosses } from './GetNewGames';
import { count_ } from './format';
import { LeftOut } from './ImportHistory';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** After an import with games that match none of your usernames: they count in no statistic until one is yours. */
function WhoAreYou({ summary }: { summary: ImportSummary }) {
  const [saving, setSaving] = useState(false);
  const { suggestions, unmatched } = summary;
  const [first] = suggestions;
  // the owner of a file is in nearly every game of it; on a tie (one game) both players are offered
  const offered = suggestions.filter((s) => s.count === first.count).slice(0, 2);
  const one = offered.length === 1;
  const claim = async (s: (typeof offered)[number]) => {
    setSaving(true);
    try {
      await importRunner().claim(s.platform, s.name);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div role="group" aria-label="Which player are you?" className="mb-3.5 rounded-xl bg-accent px-3.5 py-3">
      <p>
        {one ? (
          <>
            Is <b>{first.name}</b> you?
          </>
        ) : (
          <b>Which player are you?</b>
        )}
      </p>
      <p className="mb-2.5 text-sm text-muted-foreground">
        {unmatched.toLocaleString()} added {unmatched === 1 ? 'game matches' : 'games match'} none of your usernames
        {one && ` (${first.name} played ${first.count.toLocaleString()})`}, so{' '}
        {unmatched === 1 ? "it doesn't" : "they don't"} count in your statistics.
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        {offered.map((s) => (
          <Button
            key={`${s.platform}:${s.name}`}
            variant={one ? 'default' : 'outline'}
            disabled={saving}
            onClick={() => void claim(s)}
          >
            {one ? "Yes, that's me" : s.name}
          </Button>
        ))}
        <Link to="/settings">{one ? 'No, add my username' : 'Add my username'}</Link>
      </div>
    </div>
  );
}

/** What the last import added, on the Import page. */
export default function ImportResult({ summary }: { summary: ImportSummary }) {
  const [showRows, setShowRows] = useState(false);
  const skipped = summary.skipped ?? 0;
  // the ones that need a look first
  const rows = [...summary.rows, ...summary.known];
  const { theirs, seen } = useImport();
  const ref = useRef<HTMLDivElement>(null);
  // Brought into view once: when the import ends, or when the user comes back to see how it went.
  useEffect(() => {
    if (seen) return;
    ref.current?.scrollIntoView({ block: 'nearest' });
    importRunner().markSeen();
  }, [seen]);

  return (
    <Card ref={ref} className="scroll-mt-4">
      <h2>
        {summary.kind === 'chesscom-sync' || summary.kind === 'lichess-sync' ? 'Sync finished' : 'Import finished'}
      </h2>
      {summary.unmatched > 0 &&
        (theirs ? (
          <p className="mb-2.5 text-sm text-muted-foreground">
            These are {theirs}'s games, so they don't count in your statistics.
          </p>
        ) : (
          <WhoAreYou summary={summary} />
        ))}
      <div className="stat3">
        <div>
          <div className="big text-ok">{summary.added.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">added</div>
        </div>
        <div>
          <div className="big">{summary.duplicates.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">
            already in library{summary.updated ? `, ${summary.updated.toLocaleString()} updated` : ''}
          </div>
        </div>
        <div>
          <div className={cn('big', summary.failed && 'text-destructive')}>{summary.failed.toLocaleString()}</div>
          <div className="text-xs text-muted-foreground">could not be read</div>
        </div>
      </div>
      {skipped > 0 && (
        <p className="mb-2.5 text-sm text-muted-foreground">
          {count_(skipped, 'game')} skipped: a variant, a set-up position, or unfinished.
        </p>
      )}
      {summary.added > 0 && <KeepDataNote />}
      {rows.length > 0 && (
        <>
          <Button variant="link" onClick={() => setShowRows((v) => !v)}>
            {showRows ? 'Hide' : 'Show'} the games that were not added ({rows.length.toLocaleString()}
            {rows.length < skipped + summary.failed + summary.duplicates ? '+' : ''})
          </Button>
          {showRows && <LeftOut rows={rows} />}
        </>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <ReviewNewLosses />
        <Button asChild variant="outline">
          <Link to="/">Go to overview</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/games">Browse games</Link>
        </Button>
      </div>
    </Card>
  );
}
