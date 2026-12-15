import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Game, TimeClass } from '../db/schema';
import BulkReviewDialog from '../review/BulkReviewDialog';
import { useBulkReview } from '../review/bulkReview';
import { useGames } from '../useGames';
import Icon from '../ui/Icon';
import { PLATFORM_LABEL, QUEUE_DAYS, reviewQueue, useReviewedIds } from '../ui/reviewQueue';

const PAGE = 100;
const CLASSES: Array<TimeClass | 'all'> = ['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'];
const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;
type ReviewFilter = 'all' | 'reviewed' | 'unreviewed' | 'todo';

export default function Games() {
  const games = useGames();
  const reviewed = useReviewedIds();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [tc, setTc] = useState<TimeClass | 'all'>('all');
  const [result, setResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all');
  const rv = (params.get('review') as ReviewFilter | null) ?? 'all';
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkFor, setBulkFor] = useState<Game[] | null>(null);
  const bulk = useBulkReview();
  const allBox = useRef<HTMLInputElement>(null);

  // a selection only makes sense for the rows it was made on
  useEffect(() => setSelected(new Set()), [q, tc, result, rv]);

  useEffect(() => {
    setQ(params.get('q') ?? '');
    setShown(PAGE);
  }, [params]);
  const setRv = (v: ReviewFilter) => {
    const p = new URLSearchParams(params);
    if (v === 'all') p.delete('review');
    else p.set('review', v);
    setParams(p, { replace: true });
  };

  const rows = useMemo(() => {
    if (!games || !reviewed) return [];
    if (rv === 'todo')
      return reviewQueue(
        games.filter((g) => g.myResult),
        reviewed,
      );
    const needle = q.trim().toLowerCase();
    return games
      .filter((g) => tc === 'all' || g.timeClass === tc)
      .filter((g) => result === 'all' || g.myResult === result)
      .filter((g) => rv === 'all' || (rv === 'reviewed') === reviewed.has(g.id))
      .filter((g) => !needle || `${g.white} ${g.black} ${g.opening.name}`.toLowerCase().includes(needle))
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  }, [games, reviewed, q, tc, result, rv]);

  const selCount = rows.reduce((n, g) => n + (selected.has(g.id) ? 1 : 0), 0);
  const allOn = rows.length > 0 && selCount === rows.length;
  useEffect(() => {
    if (allBox.current) allBox.current.indeterminate = selCount > 0 && !allOn;
  }, [selCount, allOn]);
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (!games || !reviewed) return <p className="muted">Loading…</p>;
  if (games.length === 0) {
    return (
      <section className="card empty">
        <h2>No games yet</h2>
        <p className="muted">Import games from Chess.com, Lichess or any PGN to browse and review them.</p>
        <div className="row">
          <Link className="btnlink primary" to="/import">
            <Icon name="import" />
            Import games
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{rv === 'todo' ? 'To review' : 'Games'}</h1>
          <p className="sub">
            {rv === 'todo'
              ? `Losses from the last ${QUEUE_DAYS} days that have no engine review yet`
              : 'Every game in your library, newest first'}
          </p>
        </div>
        <div className="actions">
          {rows.length > 0 && (
            <button onClick={() => setBulkFor(rows)}>
              <Icon name="cpu" />
              Review {rows.length === games.length ? 'all' : 'these'} {rows.length.toLocaleString()}
            </button>
          )}
          <div className="seg" role="group" aria-label="Review status">
            {(
              [
                ['all', 'All'],
                ['todo', 'To review'],
                ['reviewed', 'Reviewed'],
                ['unreviewed', 'Not reviewed'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} className={rv === k ? 'on' : ''} onClick={() => setRv(k)}>
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>
      {rv !== 'todo' && (
        <div className="chips">
          <input
            placeholder="Search opponent or opening"
            value={q}
            style={{ width: 260, height: 32, borderRadius: 999 }}
            onChange={(e) => {
              setQ(e.target.value);
              setShown(PAGE);
            }}
            aria-label="Search opponent or opening"
          />
          <select
            className={`chip${tc !== 'all' ? ' on' : ''}`}
            value={tc}
            onChange={(e) => {
              setTc(e.target.value as TimeClass | 'all');
              setShown(PAGE);
            }}
            aria-label="Time control"
          >
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {c === 'all' ? 'All time controls' : c[0].toUpperCase() + c.slice(1)}
              </option>
            ))}
          </select>
          <select
            className={`chip${result !== 'all' ? ' on' : ''}`}
            value={result}
            onChange={(e) => {
              setResult(e.target.value as typeof result);
              setShown(PAGE);
            }}
            aria-label="Result"
          >
            <option value="all">All results</option>
            <option value="win">Wins</option>
            <option value="loss">Losses</option>
            <option value="draw">Draws</option>
          </select>
          <span className="count">{rows.length.toLocaleString()} games</span>
        </div>
      )}
      <section className="card flush">
        {rows.length === 0 ? (
          <div className="empty">
            <h2>{rv === 'todo' ? 'All caught up' : 'No games match'}</h2>
            <p className="muted">
              {rv === 'todo' ? 'Every recent loss has a review.' : 'Clear the search or pick another filter.'}
            </p>
          </div>
        ) : (
          <div className="tw">
            <table className="cards pick">
              <thead>
                <tr>
                  <th className="selcol">
                    <input
                      ref={allBox}
                      type="checkbox"
                      checked={allOn}
                      aria-label={`Select all ${rows.length} games`}
                      onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((g) => g.id)))}
                    />
                  </th>
                  <th className="left">Opponent</th>
                  <th className="left">Opening</th>
                  <th className="left">Side</th>
                  <th className="left">Result</th>
                  <th className="left hide-sm hide-md">Type</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((g) => {
                  const done = reviewed.has(g.id);
                  const act = bulk.active[g.id];
                  const queued = !act && bulk.queue.includes(g.id);
                  const on = selected.has(g.id);
                  return (
                    <tr key={g.id} className={`hover${on ? ' sel' : ''}`}>
                      <td className="selcol c-pick">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggle(g.id)}
                          aria-label={`Select ${g.opponent ? `game vs ${g.opponent}` : `${g.white} vs ${g.black}`}`}
                        />
                      </td>
                      <td className="left c-main">
                        <b style={{ fontWeight: 600 }}>{g.opponent ?? `${g.white} vs ${g.black}`}</b>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {g.oppRating ?? ''}
                          {g.oppRating ? ' · ' : ''}
                          {PLATFORM_LABEL[g.platform]}
                        </div>
                      </td>
                      <td className="left c-meta" style={{ whiteSpace: 'normal', maxWidth: 320 }}>
                        {g.opening.name}
                      </td>
                      <td className="left c-meta c-side">
                        {g.myColor ? (
                          <>
                            <i className={`side${g.myColor === 'black' ? ' b' : ''}`} />
                            {g.myColor === 'white' ? 'White' : 'Black'}
                          </>
                        ) : (
                          '–'
                        )}
                      </td>
                      <td className="left c-end">
                        {g.myResult ? (
                          <span className={`pill ${g.myResult}`}>{RESULT_LABEL[g.myResult]}</span>
                        ) : (
                          g.result
                        )}
                      </td>
                      <td className="left hide-sm hide-md c-meta" style={{ textTransform: 'capitalize' }}>
                        {g.timeClass}
                      </td>
                      <td className="c-meta c-date">
                        {new Date(g.playedAt).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="c-act">
                        <Link
                          to={`/game/${g.id}/review`}
                          className={done || act || queued ? 'btnlink' : 'btnlink primary'}
                          style={{ height: 32 }}
                        >
                          {act
                            ? `Reviewing ${Math.round((act[0] / Math.max(1, act[1])) * 100)}%`
                            : queued
                              ? 'Queued'
                              : done
                                ? 'Open review'
                                : 'Review'}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > shown && (
          <div style={{ padding: 14, borderTop: '1px solid var(--line)', textAlign: 'center' }}>
            <button onClick={() => setShown(shown + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</button>
          </div>
        )}
      </section>
      {selCount > 0 && (
        <div className="bulkbar" role="region" aria-label="Selected games">
          <b>{selCount.toLocaleString()} selected</b>
          <button className="link" onClick={() => setSelected(new Set())}>
            Clear
          </button>
          <button className="primary" onClick={() => setBulkFor(rows.filter((g) => selected.has(g.id)))}>
            <Icon name="cpu" />
            Review selected
          </button>
        </div>
      )}
      {bulkFor && (
        <BulkReviewDialog
          games={bulkFor}
          reviewed={reviewed}
          onClose={() => setBulkFor(null)}
          onQueued={() => setSelected(new Set())}
        />
      )}
    </>
  );
}
