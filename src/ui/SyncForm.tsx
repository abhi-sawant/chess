import { useState } from 'react';
import { Link } from 'react-router-dom';
import { importRunner, useImport, type ImportTask } from '../import/runner';
import { useUsernames } from '../useGames';
import { cn } from '@/lib/utils';
import Icon from './Icon';
import { PLATFORM_LABEL } from './reviewQueue';
import { scoutHref } from './scoutHref';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const dateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** On a card of the Import page: progress with Cancel while the import it started runs, then how that ended. */
export function TaskStatus({ task }: { task: ImportTask }) {
  const s = useImport();
  if (s.task !== task) return null;
  if (s.running)
    return (
      <div className="mt-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <p className="text-sm text-muted-foreground tabular-nums">{s.progress.text}</p>
          <Button variant="outline" onClick={() => importRunner().cancel()}>
            Cancel
          </Button>
        </div>
        <progress className="mt-1.5 w-full" value={s.progress.share} max={1} aria-label="Import progress" />
      </div>
    );
  if (!s.message) return null;
  const color = s.outcome === 'ok' ? 'text-ok' : s.outcome === 'failed' ? 'text-destructive' : 'text-muted-foreground';
  return <p className={cn('mt-2.5', color)}>{s.message}</p>;
}

/**
 * The username, Sync and "re-download all" of one site. The first time a name is synced it asks whose games they are,
 * because the names in the user's list decide what counts in every statistic.
 */
export default function SyncForm({
  platform,
  synced,
  ready = true,
  check,
  onSync,
}: {
  platform: 'chesscom' | 'lichess';
  /** the last sync of a name (lowercase): when, and what it stored ("12 months"). undefined if never synced */
  synced: (name: string) => { at: string; detail: string } | undefined;
  ready?: boolean;
  /** false when something else is needed first; it then shows what */
  check?: () => boolean;
  onSync: (name: string, mine: boolean, full: boolean) => void;
}) {
  const usernames = useUsernames();
  const { running } = useImport();
  const saved = usernames?.filter((u) => u.platform === platform).map((u) => u.name) ?? [];
  const [typed, setTyped] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const text = typed ?? saved[0] ?? '';
  const name = text.trim().replace(/^@/, '');
  const mine = saved.some((n) => n.toLowerCase() === name.toLowerCase());
  const last = name ? synced(name.toLowerCase()) : undefined;
  const site = PLATFORM_LABEL[platform];

  const go = (asMine: boolean, full = false) => {
    if (check && !check()) return;
    setAsking(false);
    onSync(name, asMine, full);
  };
  const sync = () => {
    if (!name || running || !ready || !usernames) return;
    if (mine || last) go(mine);
    else if (!check || check()) setAsking(true);
  };

  return (
    <>
      <div className="mt-auto flex flex-wrap items-center gap-2.5">
        <Input
          placeholder={`${site} username`}
          aria-label={`${site} username`}
          value={text}
          list={`${platform}-users`}
          disabled={running}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setTyped(e.target.value);
            setAsking(false);
          }}
          onKeyDown={(e) => e.key === 'Enter' && sync()}
        />
        <datalist id={`${platform}-users`}>
          {saved.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <Button disabled={!name || running || !ready || asking} onClick={sync}>
          <Icon name="retry" />
          Sync games
        </Button>
        {!running && last && (
          <span className="text-xs text-muted-foreground">
            Last synced {dateTime(last.at)} · {last.detail} ·{' '}
            <Button variant="link" onClick={() => go(mine, true)} title="Download every game again, not only new ones">
              re-download all
            </Button>
          </span>
        )}
      </div>
      {asking && !running && (
        <div role="group" aria-label="Whose games are these?" className="mt-2.5 rounded-xl bg-accent px-3.5 py-3">
          <p className="mb-2">
            Is <b>{name}</b> you on {site}? Only your own games count in your statistics.
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button autoFocus onClick={() => go(true)}>
              Yes, that's me
            </Button>
            <Button variant="outline" onClick={() => go(false)}>
              No, someone else
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
          <p className="mt-2 text-sm">
            Preparing for a game against them? <Link to={scoutHref(platform, name)}>Scout them</Link> instead, and their
            games stay out of your library.
          </p>
        </div>
      )}
      {!running && last && !mine && usernames && (
        <p className="mt-2 text-sm text-muted-foreground">
          {name} isn't one of your usernames, so these games don't count in your statistics.{' '}
          <Link to="/settings">Edit usernames</Link>
        </p>
      )}
      <TaskStatus task={platform} />
    </>
  );
}
