import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useGameFacts } from '../db/useGameFacts';
import { applyFilters, openingTree, timeClassesByCount, type Filters } from '../stats';
import { db } from '../db/schema';
import { Button } from '@/components/ui/button';
import Icon from '../ui/Icon';
import { PLATFORM_LABEL } from '../ui/reviewQueue';

const int = (n: number) => n.toLocaleString();
const pct = (n: number) => `${n.toFixed(1)}%`;
const RESULT_LABEL = { win: 'Won', loss: 'Lost', draw: 'Drawn' } as const;

function lineText(moves: string[]): string {
  return moves.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ');
}

type Row = { eco: string; games: number; wins: number; losses: number; draws: number; winPct: number };

function Wdl({ o }: { o: Row }) {
  const w = (n: number) => `${o.games ? (n / o.games) * 100 : 0}%`;
  return (
    <span className="wdlbar" title={`${o.wins} won · ${o.draws} drawn · ${o.losses} lost`}>
      <i style={{ width: w(o.wins), background: 'var(--ok)' }} />
      <i style={{ width: w(o.draws), background: 'var(--draw)' }} />
      <i style={{ width: w(o.losses), background: 'var(--bad)' }} />
    </span>
  );
}

const FAMILY_LIMIT = 60;

export default function Openings() {
  const all = useGameFacts();
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState<Filters>({});
  const [open, setOpen] = useState<string | null>(null); // expanded family
  const [showAll, setShowAll] = useState(false); // a big library has hundreds of families: render the top ones first
  const sel = params.get('sel');
  const setSel = (name: string) => setParams({ sel: name }, { replace: true });

  const games = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  const tree = useMemo(() => openingTree(games), [games]);
  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  const hasMine = mine.length > 0;
  const classes = useMemo(() => timeClassesByCount(mine), [mine]);

  // A family picked from search or the overview opens its variations.
  useEffect(() => {
    if (sel && tree.some((t) => t.name === sel)) setOpen(sel);
  }, [sel, tree]);
  // On a single-column layout the detail card sits above the list, so bring it into view when one is picked.
  useEffect(() => {
    if (sel && window.matchMedia('(max-width: 1180px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [sel]);

  const selGames = useMemo(
    () =>
      sel
        ? games
            .filter((g) => g.opening.name === sel || g.opening.family === sel)
            .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
        : [],
    [games, sel],
  );
  const selRow: Row | undefined = useMemo(() => {
    if (!sel) return undefined;
    const fam = tree.find((t) => t.name === sel);
    return fam ?? tree.flatMap((t) => t.variations).find((v) => v.name === sel);
  }, [tree, sel]);
  const exampleId = (selGames.find((g) => g.opening.name === sel) ?? selGames[0])?.id;
  // only this one game is loaded in full, for the opening's move list
  const example = useLiveQuery(async () => (exampleId ? await db.games.get(exampleId) : undefined), [exampleId]);

  if (!all) return <p className="muted">Loading…</p>;
  if (!hasMine) {
    return (
      <section className="card empty">
        <h2>No openings to explore yet</h2>
        <p className="muted">Import games and add your username in Settings so your side of each game is known.</p>
        <div className="row">
          <Button asChild>
            <Link to="/import">
              <Icon name="import" />
              Import games
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/settings">Settings</Link>
          </Button>
        </div>
      </section>
    );
  }
  const shown = showAll ? tree : tree.filter((t, i) => i < FAMILY_LIMIT || t.name === open || t.name === sel);
  const set = (k: keyof Filters, v: string) => setF((p) => ({ ...p, [k]: v || undefined }));

  const row = (name: string, o: Row, indent: boolean, toggle?: () => void) => (
    <tr
      key={`${indent ? 'v' : 'f'}:${name}`}
      className={`clickrow${sel === name ? ' sel' : ''}`}
      onClick={() => setSel(name)}
    >
      <td className="c-main" style={{ paddingLeft: indent ? 48 : undefined }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {toggle ? (
            <button
              className="iconbtn"
              style={{ width: 24, height: 24, border: 0, borderRadius: 6 }}
              aria-label={open === name ? 'Hide variations' : 'Show variations'}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
            >
              <Icon name="chevron" size="sm" className={open === name ? 'rot' : undefined} />
            </button>
          ) : (
            !indent && <span style={{ width: 24 }} />
          )}
          {!indent && <span className="eco">{o.eco || '—'}</span>}
          <span style={{ fontWeight: indent ? 400 : 500 }}>
            {indent ? name.split(':').slice(1).join(':').trim() || name : name}
          </span>
        </span>
      </td>
      <td className="c-meta">
        {int(o.games)}
        <span className="only-sm"> games</span>
      </td>
      <td className="hide-sm">
        <Wdl o={o} />
      </td>
      <td className={`c-end${o.winPct < 45 ? ' bad' : ''}`}>{pct(o.winPct)}</td>
    </tr>
  );

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Openings</h1>
          <p className="sub">Named from the positions you reached, so transpositions land in the right place</p>
        </div>
      </div>
      <div className="chips">
        <div className="seg" role="group" aria-label="Colour">
          {(
            [
              ['', 'Both colours'],
              ['white', 'As White'],
              ['black', 'As Black'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} className={(f.color ?? '') === v ? 'on' : ''} onClick={() => set('color', v)}>
              {l}
            </button>
          ))}
        </div>
        <select
          className={`chip${f.timeClass ? ' on' : ''}`}
          value={f.timeClass ?? ''}
          onChange={(e) => set('timeClass', e.target.value)}
          aria-label="Time control"
        >
          <option value="">All time controls</option>
          {classes.map((c) => (
            <option key={c} value={c}>
              {c[0].toUpperCase() + c.slice(1)}
            </option>
          ))}
        </select>
        <span className="count">
          {int(games.length)} games · {int(tree.length)} opening families
        </span>
      </div>

      <div className={`ov-r3${sel ? ' has-sel' : ''}`}>
        <section className="card flush">
          <div className="tw">
            <table className="cards">
              <thead>
                <tr>
                  <th>Opening</th>
                  <th>Games</th>
                  <th className="hide-sm">Won · drawn · lost</th>
                  <th>Win rate</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((fam) => [
                  row(
                    fam.name,
                    fam,
                    false,
                    fam.variations.length > 1 ? () => setOpen(open === fam.name ? null : fam.name) : undefined,
                  ),
                  ...(open === fam.name ? fam.variations.map((v) => row(v.name, v, true)) : []),
                ])}
              </tbody>
            </table>
          </div>
          {tree.length > shown.length && (
            <div className="row" style={{ justifyContent: 'center', padding: 12 }}>
              <Button variant="outline" onClick={() => setShowAll(true)}>
                Show all {int(tree.length)} families
              </Button>
            </div>
          )}
        </section>

        <section className="card opening-detail">
          {!sel || !selRow ? (
            <div className="empty" style={{ padding: '40px 8px' }}>
              <span
                className="tile"
                style={{
                  margin: '0 auto 12px',
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  background: 'var(--soft)',
                  color: 'var(--accent)',
                }}
              >
                <Icon name="openings" />
              </span>
              <h2>Pick an opening</h2>
              <p className="muted">See its moves, how you score with it and every game you played in it.</p>
            </div>
          ) : (
            <>
              <div className="cardhead" style={{ alignItems: 'flex-start' }}>
                <div>
                  <span className="eco">{selRow.eco || '—'}</span>
                  <h2 style={{ display: 'inline' }}>{sel}</h2>
                </div>
                <button className="only-narrow" onClick={() => setParams({}, { replace: true })}>
                  <Icon name="chevron" size="sm" className="rot-back" />
                  All openings
                </button>
              </div>
              {example && (
                <p
                  className="line-moves"
                  style={{ background: 'var(--sunken)', borderRadius: 10, padding: '10px 12px' }}
                >
                  {lineText(example.moves.slice(0, example.opening.plies))}
                </p>
              )}
              <div className="stat3">
                <div>
                  <small className="muted">Games</small>
                  <div className="big">{int(selRow.games)}</div>
                </div>
                <div>
                  <small className="muted">Win rate</small>
                  <div className="big">{pct(selRow.winPct)}</div>
                </div>
                <div>
                  <small className="muted">W · D · L</small>
                  <div style={{ fontWeight: 600, marginTop: 8, whiteSpace: 'nowrap' }}>
                    {selRow.wins} · {selRow.draws} · {selRow.losses}
                  </div>
                </div>
              </div>
              <p className="muted" style={{ marginBottom: 6 }}>
                Newest first, up to 50 games.
              </p>
              <div className="tw" style={{ maxHeight: 420, overflowY: 'auto' }}>
                <table className="cards">
                  <thead>
                    <tr>
                      <th>Opponent</th>
                      <th className="left">Result</th>
                      <th>Date</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {selGames.slice(0, 50).map((g) => (
                      <tr key={g.id}>
                        <td className="c-main" style={{ overflowWrap: 'anywhere' }}>
                          <i className={`side${g.myColor === 'black' ? ' b' : ''}`} />
                          {g.opponent}
                          <span className="muted" style={{ fontSize: 12 }}>
                            {' '}
                            · {PLATFORM_LABEL[g.platform]}
                          </span>
                        </td>
                        <td className="left c-end">
                          {g.myResult && <span className={`pill ${g.myResult}`}>{RESULT_LABEL[g.myResult]}</span>}
                        </td>
                        <td className="c-meta">
                          {new Date(g.playedAt).toLocaleDateString(undefined, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td className="c-act">
                          <Link to={`/game/${g.id}/review`} className="link">
                            Review
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
