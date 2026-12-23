import { useEffect, useEffectEvent, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { importRunner, useImport } from '../import/runner';
import { protectImportedData } from '../pwa/pwa';
import { announce } from './announce';
import Icon from './Icon';
import { cleanPath } from './pageTitle';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/**
 * A running import or sync, and its result until it was seen, so leaving the Import page hides neither. It sits in the
 * sidebar; `compact` is the short form for the top bar on small screens.
 */
export default function ImportStatus({ compact = false }: { compact?: boolean }) {
  const s = useImport();
  const onImportPage = cleanPath(useLocation().pathname) === '/import';
  const added = s.summary?.added ?? 0;
  const say = useEffectEvent(() => s.message && announce(s.message));
  const ran = useRef(s.running);
  useEffect(() => {
    if (ran.current && !s.running) say();
    ran.current = s.running;
  }, [s.running]);
  useEffect(() => {
    if (added > 0) void protectImportedData();
  }, [added]);

  if (!s.running && (s.seen || onImportPage)) return null;
  const pct = s.progress.share === undefined ? undefined : Math.round(s.progress.share * 100);
  const label = s.running
    ? `${s.auto ? 'Checking for games' : 'Importing'}${pct === undefined ? '…' : ` · ${pct}%`}`
    : s.outcome === 'failed'
      ? added
        ? 'Sync incomplete'
        : 'Import failed'
      : s.outcome === 'cancelled'
        ? 'Import cancelled'
        : `${added ? added.toLocaleString() : 'No'} new ${added === 1 ? 'game' : 'games'}`;
  const short = s.running ? (pct === undefined ? '…' : `${pct}%`) : s.outcome === 'ok' ? 'Done' : 'Stopped';
  const detail = s.running ? s.progress.text : s.message;

  return (
    <div className="flex items-center">
      <Button
        asChild
        variant="outline"
        className={cn(
          'whitespace-nowrap tabular-nums',
          compact
            ? 'h-10 rounded-xl px-3'
            : 'h-auto min-h-9 min-w-0 flex-1 flex-wrap justify-start gap-y-1.5 px-2.5 py-2',
        )}
      >
        <Link to="/import" title={detail} aria-label={`${label}. ${detail}`}>
          <Icon name="import" />
          {compact ? short : label}
          {s.running && !compact && (
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <i
                key={pct === undefined ? 'unknown' : 'known'} // no shrinking from the full bar to the first percent
                className="block h-full bg-primary transition-[width] duration-300"
                style={{ width: `${pct ?? 100}%`, opacity: pct === undefined ? 0.4 : 1 }}
              />
            </span>
          )}
        </Link>
      </Button>
      {!compact && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground"
          aria-label={s.running ? 'Cancel the import' : 'Dismiss'}
          title={s.running ? 'Cancel the import. Games imported so far are kept.' : 'Dismiss'}
          onClick={() => (s.running ? importRunner().cancel() : importRunner().markSeen())}
        >
          <Icon name="x" />
        </Button>
      )}
    </div>
  );
}
