import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/schema';
import type { EngineId } from '../engine/engines';
import { bulkProgress, bulkReview, useBulkReview, useSavedBulkQueue } from '../review/bulkReview';
import Icon from './Icon';
import { Button } from '@/components/ui/button';

function etaText(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'under a minute';
  if (min < 90) return `about ${min} min`;
  const h = min / 60;
  return h < 48 ? `about ${h < 10 ? h.toFixed(1) : Math.round(h)} h` : `about ${Math.round(h / 24)} days`;
}

/** Topbar indicator for a running (or just finished) bulk review, with details and cancel in a popover. */
export default function BulkReviewStatus() {
  const s = useBulkReview();
  const saved = useSavedBulkQueue();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const activeIds = Object.keys(s.active);
  const failedIds = s.failed.map((f) => f.id);
  const names =
    useLiveQuery(async () => {
      const ids = [...activeIds, ...failedIds];
      if (!ids.length) return {};
      const gs = await db.games.bulkGet(ids);
      return Object.fromEntries(gs.filter(Boolean).map((g) => [g!.id, g!.opponent ?? `${g!.white} vs ${g!.black}`]));
    }, [activeIds.join(), failedIds.join()]) ?? {};

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  if (s.status === 'idle' && !s.finished) {
    if (!saved) return null;
    // a bulk review was interrupted (tab closed or reloaded): offer to carry on with what was left
    const resume = async () => {
      const r = await bulkReview().enqueue(saved.ids, { engine: saved.engine as EngineId, depth: saved.depth });
      if (r.queued === 0) await db.settings.delete('bulkQueue');
    };
    return (
      <div className="bulkstat">
        <Button
          variant="outline"
          className="h-10 rounded-xl"
          onClick={() => void resume()}
          title="Continue the bulk review that was interrupted"
        >
          <Icon name="cpu" />
          <span>Resume review · {saved.ids.length.toLocaleString()} left</span>
        </Button>
        <Button
          variant="link"
          aria-label="Discard the unfinished review"
          onClick={() => void db.settings.delete('bulkQueue')}
        >
          ✕
        </Button>
      </div>
    );
  }

  const finished = s.done + s.failed.length;
  const pct = Math.round(bulkProgress(s) * 100);
  const running = s.status !== 'idle';
  const left = s.total - finished;
  const eta = running && s.startedAt && s.done >= 3 && left > 0 ? etaText(((now - s.startedAt) / s.done) * left) : '';
  const label = running
    ? s.status === 'cancelling'
      ? 'Stopping…'
      : `Reviewing ${Math.min(finished + 1, s.total)} / ${s.total}`
    : s.error
      ? 'Bulk review failed'
      : s.finished?.cancelled
        ? `Stopped · ${s.done} reviewed`
        : `${s.done} reviewed${s.failed.length ? ` · ${s.failed.length} failed` : ''}`;

  return (
    <div className="bulkstat" ref={ref}>
      <Button
        variant="outline"
        className="h-10 rounded-xl"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Bulk review progress"
      >
        <Icon name="cpu" />
        <span>{label}</span>
        {running && (
          <span className="bar" aria-hidden="true">
            <i style={{ width: `${pct}%` }} />
          </span>
        )}
      </Button>
      {open && (
        <div className="pop" role="dialog" aria-label="Bulk review">
          <b>
            {running ? `Bulk review · ${pct}%` : s.finished?.cancelled ? 'Bulk review stopped' : 'Bulk review finished'}
          </b>
          <span className="muted">
            {s.done} of {s.total} done{s.queue.length ? ` · ${s.queue.length} waiting` : ''} · depth {s.depth}
            {eta && ` · ${eta} left`}
          </span>
          {running && <progress value={pct} max={100} style={{ width: '100%' }} />}
          {activeIds.length > 0 && (
            <ul>
              {activeIds.map((id) => (
                <li key={id}>
                  <Link to={`/game/${id}/review`} onClick={() => setOpen(false)}>
                    {names[id] ?? 'Game'}
                  </Link>
                  <span className="muted">{Math.round((s.active[id][0] / Math.max(1, s.active[id][1])) * 100)}%</span>
                </li>
              ))}
            </ul>
          )}
          {s.notice && <span className="muted">{s.notice}</span>}
          {s.error && <span className="bad">{s.error}</span>}
          {s.failed.length > 0 && (
            <>
              <span className="bad">{s.failed.length} failed</span>
              <ul>
                {s.failed.map((f) => (
                  <li key={f.id}>
                    <Link to={`/game/${f.id}/review`} onClick={() => setOpen(false)}>
                      {names[f.id] ?? 'Game'}
                    </Link>
                    <span
                      className="muted"
                      title={f.error}
                      style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}
                    >
                      {f.error}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {running ? (
              <Button variant="outline" onClick={() => bulkReview().cancel()} disabled={s.status === 'cancelling'}>
                Stop
              </Button>
            ) : (
              <>
                <Button asChild variant="outline">
                  <Link to="/games?review=reviewed" onClick={() => setOpen(false)}>
                    Reviewed games
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    bulkReview().dismiss();
                    setOpen(false);
                  }}
                >
                  Dismiss
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
