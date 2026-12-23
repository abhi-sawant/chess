import { cn } from '@/lib/utils';
import { useCallback, useEffect, useState } from 'react';
import { db } from '../db/schema';
import type { EngineId } from '../engine/engines';
import { DEPTHS, loadPrefs, savePrefs, type ReviewPrefs } from '../engine/prefs';
import { hasPoolModes } from '../engine/reviewEngine';
import { knownSpeed, reviewDuration, testSpeed } from '../engine/speed';
import { bulkReview, bulkTimeLeft, upToDateIds, useBulkReview } from './bulkReview';
import EnginePicker from './EnginePicker';
import { canKeepScreenOn } from './wakeLock';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const GB = 1024 ** 3;
/** stored bytes per position when there is no review yet to measure (3 candidate lines of up to 20 moves) */
const BYTES_PER_POS = 800;

interface Counts {
  /** games that already have an up-to-date review (an outdated one is run again, like the runner does) */
  already: number;
  /** positions to analyse with and without re-running the reviewed ones */
  posTodo: number;
  posAll: number;
  /** projected storage for the reviews to be written, and what the browser still allows */
  needBytes: number;
  freeBytes?: number;
}

/** Counts from the slim facts rows (reviewed flag and move count), so a 50k selection never loads a game. */
async function countsFor(ids: string[]): Promise<Counts> {
  const upToDate = await upToDateIds(ids);
  let already = 0;
  let posTodo = 0;
  let posAll = 0;
  for (let i = 0; i < ids.length; i += 2000) {
    for (const f of await db.gameFacts.bulkGet(ids.slice(i, i + 2000))) {
      if (!f) continue;
      const n = (f.plies ?? 40) + 1;
      posAll += n;
      if (upToDate.has(f.id)) already++;
      else posTodo += n;
    }
  }
  // measure a few real reviews for the size per position, if any exist
  let perPos = BYTES_PER_POS;
  const sample = await db.reviews.limit(8).toArray();
  const pos = sample.reduce((a, r) => a + r.plies.length, 0);
  if (pos > 0) perPos = sample.reduce((a, r) => a + JSON.stringify(r).length, 0) / pos;
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  const freeBytes = est?.quota !== undefined && est.usage !== undefined ? est.quota - est.usage : undefined;
  return { already, posTodo, posAll, needBytes: posTodo * perPos, freeBytes };
}

interface Props {
  /** ids of the games to review */
  ids: string[];
  onClose: () => void;
  /** called after games were queued */
  onQueued?: () => void;
}

export default function BulkReviewDialog({ ids, onClose, onQueued }: Props) {
  const bulk = useBulkReview();
  const [prefs, setPrefs] = useState<ReviewPrefs>(loadPrefs);
  const [rerun, setRerun] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const joining = bulk.status === 'running';

  const updatePrefs = useCallback((p: ReviewPrefs) => {
    setPrefs(p);
    savePrefs(p);
  }, []);
  const setEngine = useCallback((engine: EngineId) => updatePrefs({ ...loadPrefs(), engine }), [updatePrefs]);

  const [counts, setCounts] = useState<Counts>();
  useEffect(() => {
    let live = true;
    void countsFor(ids).then((c) => live && setCounts(c));
    return () => {
      live = false;
    };
  }, [ids]);
  const already = counts?.already ?? 0;
  const todoCount = rerun ? ids.length : ids.length - already;
  const positions = counts ? (rerun ? counts.posAll : counts.posTodo) : 0;
  const lowSpace = !!counts && counts.freeBytes !== undefined && counts.needBytes > counts.freeBytes * 0.8;
  const engine = joining ? bulk.engine : prefs.engine;
  const depth = joining ? bulk.depth : prefs.depth;
  const mode = joining ? bulk.mode : prefs.mode;
  const [tested, setTested] = useState<EngineId[]>([]);
  const speed = knownSpeed(engine, depth, mode);
  // a device that never reviewed anything with this engine is measured once; a running review would spoil it
  const needsTest = !speed && bulk.status === 'idle' && !tested.includes(engine);
  useEffect(() => {
    if (!needsTest) return;
    let live = true;
    void testSpeed(engine, depth, mode)
      .catch(() => undefined)
      .then(() => live && setTested((t) => [...t, engine]));
    return () => {
      live = false;
    };
  }, [needsTest, engine, depth, mode]);
  // games joining a run go at its speed, after what it still has to do
  const ahead = joining ? (bulkTimeLeft(bulk) ?? 0) / 1000 : 0;

  async function go() {
    setBusy(true);
    setMsg('');
    // a big run is worth keeping the data of: ask the browser not to evict it (no prompt in most browsers)
    if (ids.length >= 200) void navigator.storage?.persist?.();
    const r = await bulkReview().enqueue(ids, { engine, depth, mode, rerun });
    setBusy(false);
    if (r.queued === 0) {
      setMsg(
        r.elsewhere
          ? 'A review is running in another tab. Add these games there, or wait until it is done.'
          : bulk.status === 'cancelling'
            ? 'The current run is still stopping. Try again in a moment.'
            : 'Nothing to do: these games are already reviewed or queued.',
      );
      return;
    }
    onQueued?.();
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false} className="sm:max-w-120" aria-describedby="bulk-desc">
        <div className="flex flex-wrap items-center gap-2.5 justify-between">
          <DialogTitle className="m-0 text-base font-semibold tracking-tight">
            Review {ids.length.toLocaleString()} game{ids.length === 1 ? '' : 's'}
          </DialogTitle>
          <Button variant="link" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </div>
        <DialogDescription id="bulk-desc" className="m-0 text-sm text-muted-foreground">
          Games are analysed with Stockfish 19 on your device and saved as they finish. You can keep using the app while
          it runs; keep this tab open.
          {canKeepScreenOn() && ' The screen stays on while the tab is showing.'}
        </DialogDescription>

        {joining ? (
          <p className="m-0 text-sm text-muted-foreground">
            A bulk review is already running. These games join it and use its settings (
            {engine === 'lite-mt' ? 'multi-thread Lite' : engine === 'full' ? 'Full NNUE' : 'Lite'}, depth {depth}).
          </p>
        ) : (
          <>
            <EnginePicker value={prefs.engine} onChange={setEngine} disabled={busy} />
            <label className="row">
              Depth
              <Select
                value={String(prefs.depth)}
                disabled={busy}
                onValueChange={(v) => updatePrefs({ ...prefs, depth: Number(v) })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DEPTHS.map((d) => (
                    <SelectItem key={d} value={String(d)}>
                      {d}
                      {d === 16 ? ' (balanced)' : d <= 12 ? ' (fast)' : d >= 20 ? ' (slow)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            {hasPoolModes(prefs.engine) && (
              <div className="grid gap-1.5">
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  Speed
                  <ButtonGroup aria-label="Speed">
                    {(
                      [
                        ['balanced', 'Balanced'],
                        ['maximum', 'Maximum'],
                      ] as const
                    ).map(([k, l]) => (
                      <ButtonGroupItem
                        key={k}
                        active={prefs.mode === k}
                        disabled={busy}
                        onClick={() => updatePrefs({ ...prefs, mode: k })}
                      >
                        {l}
                      </ButtonGroupItem>
                    ))}
                  </ButtonGroup>
                </div>
                <p className="m-0 text-xs text-muted-foreground">
                  {prefs.mode === 'maximum'
                    ? 'Uses almost the whole processor. Other apps may feel slower until it is done.'
                    : 'Takes longer, but leaves room for other apps and keeps the device cooler.'}
                </p>
              </div>
            )}
          </>
        )}

        {already > 0 && (
          <label className="row gap-2">
            <Checkbox checked={rerun} onCheckedChange={(v) => setRerun(v === true)} disabled={busy} />
            <span>
              Re-run the {already.toLocaleString()} already reviewed{' '}
              <span className="text-xs text-muted-foreground">(otherwise skipped)</span>
            </span>
          </label>
        )}

        <p className="m-0 text-sm text-muted-foreground">
          {!counts ? (
            'Counting…'
          ) : todoCount === 0 ? (
            'Every one of these games already has an up-to-date review.'
          ) : (
            <>
              {todoCount.toLocaleString()} game{todoCount === 1 ? '' : 's'}, {positions.toLocaleString()} positions ·{' '}
              {speed
                ? reviewDuration((positions * speed.ms) / 1000, speed.source)
                : needsTest
                  ? 'checking the speed of this device…'
                  : 'time left shows once it runs'}
              {ahead > 60 && ` after the current run`}
            </>
          )}
        </p>
        {counts && todoCount > 0 && counts.needBytes > 0.5 * GB && (
          <p className={cn('m-0 text-sm', lowSpace ? 'text-destructive' : 'text-muted-foreground')}>
            The reviews will take about {(counts.needBytes / GB).toFixed(1)} GB of browser storage
            {counts.freeBytes !== undefined ? ` (about ${(counts.freeBytes / GB).toFixed(1)} GB is free)` : ''}.
            {lowSpace ? ' That may not fit: review fewer games, or free up disk space.' : ''}
          </p>
        )}
        {msg && <p className="m-0 text-sm text-destructive">{msg}</p>}

        <div className="flex flex-wrap items-center gap-2.5 justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void go()} disabled={busy || !counts || todoCount === 0}>
            {joining ? 'Add to queue' : 'Start review'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
