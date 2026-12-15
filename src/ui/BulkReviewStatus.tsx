import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/schema';
import { bulkProgress, bulkReview, useBulkReview } from '../review/bulkReview';
import Icon from './Icon';

/** Topbar indicator for a running (or just finished) bulk review, with details and cancel in a popover. */
export default function BulkReviewStatus() {
  const s = useBulkReview();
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

  if (s.status === 'idle' && !s.finished) return null;

  const finished = s.done + s.failed.length;
  const pct = Math.round(bulkProgress(s) * 100);
  const running = s.status !== 'idle';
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
      <button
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
      </button>
      {open && (
        <div className="pop" role="dialog" aria-label="Bulk review">
          <b>
            {running ? `Bulk review · ${pct}%` : s.finished?.cancelled ? 'Bulk review stopped' : 'Bulk review finished'}
          </b>
          <span className="muted">
            {s.done} of {s.total} done{s.queue.length ? ` · ${s.queue.length} waiting` : ''} · depth {s.depth}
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
              <button onClick={() => bulkReview().cancel()} disabled={s.status === 'cancelling'}>
                Stop
              </button>
            ) : (
              <>
                <Link className="btnlink" to="/games?review=reviewed" onClick={() => setOpen(false)}>
                  Reviewed games
                </Link>
                <button
                  onClick={() => {
                    bulkReview().dismiss();
                    setOpen(false);
                  }}
                >
                  Dismiss
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
