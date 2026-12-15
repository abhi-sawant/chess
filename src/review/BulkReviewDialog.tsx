import { useCallback, useState } from 'react';
import type { Game } from '../db/schema';
import type { EngineId } from '../engine/engines';
import { DEPTHS, loadPrefs, savePrefs, type ReviewPrefs } from '../engine/prefs';
import { bulkReview, defaultPoolSize, useBulkReview } from './bulkReview';
import EnginePicker from './EnginePicker';

/** very rough seconds per position at each depth (MultiPV 3, one single-thread engine) */
const SEC_PER_POS: Record<number, number> = { 12: 0.15, 14: 0.3, 16: 0.6, 18: 1.2, 20: 2.5 };

function duration(sec: number): string {
  if (sec < 60) return 'under a minute';
  if (sec < 90) return 'about a minute';
  const min = Math.round(sec / 60);
  if (min < 90) return `about ${min} minutes`;
  const h = sec / 3600;
  return `about ${h < 10 ? h.toFixed(1) : Math.round(h)} hours`;
}

interface Props {
  games: Game[];
  /** ids that already have a stored review */
  reviewed: Set<string>;
  onClose: () => void;
  /** called after games were queued */
  onQueued?: () => void;
}

export default function BulkReviewDialog({ games, reviewed, onClose, onQueued }: Props) {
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

  const already = games.filter((g) => reviewed.has(g.id)).length;
  const todo = rerun ? games : games.filter((g) => !reviewed.has(g.id));
  const positions = todo.reduce((a, g) => a + g.moves.length + 1, 0);
  const engine = joining ? bulk.engine : prefs.engine;
  const depth = joining ? bulk.depth : prefs.depth;
  const est = (positions * (SEC_PER_POS[depth] ?? 0.6)) / defaultPoolSize(engine);

  async function go() {
    setBusy(true);
    setMsg('');
    const r = await bulkReview().enqueue(
      games.map((g) => g.id),
      { engine, depth, rerun },
    );
    setBusy(false);
    if (r.queued === 0) {
      setMsg(
        bulk.status === 'cancelling'
          ? 'The current run is still stopping. Try again in a moment.'
          : 'Nothing to do: these games are already reviewed or queued.',
      );
      return;
    }
    onQueued?.();
    onClose();
  }

  return (
    <div className="modal" onClick={onClose}>
      <div
        className="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 480, width: '100%', display: 'grid', gap: 12 }}
      >
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="bulk-title" style={{ margin: 0 }}>
            Review {games.length.toLocaleString()} game{games.length === 1 ? '' : 's'}
          </h2>
          <button className="link" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Games are analysed one after another with Stockfish 19 on your device and saved as they finish. You can keep
          using the app while it runs; keep this tab open.
        </p>

        {joining ? (
          <p className="muted" style={{ margin: 0 }}>
            A bulk review is already running. These games join it and use its settings (
            {engine === 'lite-mt' ? 'multi-thread Lite' : engine === 'full' ? 'Full NNUE' : 'Lite'}, depth {depth}).
          </p>
        ) : (
          <>
            <EnginePicker value={prefs.engine} onChange={setEngine} disabled={busy} />
            <label className="row">
              Depth
              <select
                value={prefs.depth}
                disabled={busy}
                onChange={(e) => updatePrefs({ ...prefs, depth: Number(e.target.value) })}
              >
                {DEPTHS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                    {d === 16 ? ' (balanced)' : d <= 12 ? ' (fast)' : d >= 20 ? ' (slow)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        {already > 0 && (
          <label className="row" style={{ gap: 8 }}>
            <input type="checkbox" checked={rerun} onChange={(e) => setRerun(e.target.checked)} disabled={busy} />
            <span>
              Re-run the {already.toLocaleString()} already reviewed <span className="muted">(otherwise skipped)</span>
            </span>
          </label>
        )}

        <p className="muted" style={{ margin: 0 }}>
          {todo.length === 0 ? (
            'Every one of these games already has a review.'
          ) : (
            <>
              {todo.length.toLocaleString()} game{todo.length === 1 ? '' : 's'}, {positions.toLocaleString()} positions
              · {duration(est)} (rough estimate)
            </>
          )}
        </p>
        {msg && (
          <p className="bad" style={{ margin: 0 }}>
            {msg}
          </p>
        )}

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => void go()} disabled={busy || todo.length === 0}>
            {joining ? 'Add to queue' : 'Start review'}
          </button>
        </div>
      </div>
    </div>
  );
}
