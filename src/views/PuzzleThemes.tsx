import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import type { PuzzleMeta } from '../puzzles/codec';
import { useAttempts } from '../puzzles/store';
import { themeStats, type ThemeStat } from '../puzzles/stats';
import { groupsFor, openingName } from '../puzzles/themes';
import { NotInstalled, PuzzleNav } from '../puzzles/ui/common';
import { useMyPuzzles, usePuzzleMeta } from '../puzzles/ui/hooks';

/** Counts per theme and per opening family, from the shard counts in meta.json. */
function totals(meta: PuzzleMeta) {
  const themes = new Map<string, number>();
  const openings = new Map<string, number>();
  for (const s of meta.shards) {
    for (const [i, n] of Object.entries(s.themes)) {
      const k = meta.themes[+i];
      themes.set(k, (themes.get(k) ?? 0) + n);
    }
    for (const [i, n] of Object.entries(s.openings)) {
      const k = meta.openings[+i];
      openings.set(k, (openings.get(k) ?? 0) + n);
    }
  }
  return { themes, openings };
}

function Tile({
  to,
  name,
  desc,
  count,
  stat,
}: {
  to: string;
  name: string;
  desc?: string;
  count?: number;
  stat?: ThemeStat;
}) {
  return (
    <Link to={to} className="pz-theme">
      <b>{name}</b>
      {desc && <small>{desc}</small>}
      <span className="meta">
        {count !== undefined && <span>{count.toLocaleString()} puzzles</span>}
        {stat && (
          <span className={stat.pct >= 60 ? 'good' : stat.pct < 40 ? 'bad' : ''}>
            {stat.pct}% of {stat.played}
          </span>
        )}
      </span>
    </Link>
  );
}

export default function PuzzleThemes() {
  const meta = usePuzzleMeta();
  const attempts = useAttempts();
  const mine = useMyPuzzles();
  const counts = useMemo(() => (meta ? totals(meta) : undefined), [meta]);
  const stats = useMemo(() => new Map((attempts ? themeStats(attempts) : []).map((s) => [s.theme, s])), [attempts]);

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Puzzle themes</h1>
          <p className="sub">
            Train one tactic, mate pattern or phase at a time. Your solve rate shows on themes you have played.
          </p>
        </div>
      </div>
      <PuzzleNav />
      {meta === null && <NotInstalled />}
      <section className="card">
        <h2>Recommended</h2>
        <div className="pz-themes">
          <Tile
            to="/puzzles/train/mix"
            name="Healthy mix"
            desc="A bit of everything, matched to your rating."
            count={meta?.total}
          />
          <Tile
            to="/puzzles/train/mine"
            name="From my games"
            desc="Your own reviewed mistakes, as puzzles."
            count={mine?.length}
          />
          <Tile to="/puzzles/openings" name="By opening" desc="Puzzles from the openings you play." />
        </div>
      </section>
      {meta &&
        counts &&
        groupsFor(meta.themes).map((g) => (
          <section className="card" key={g.name}>
            <h2>{g.name}</h2>
            <div className="pz-themes">
              {g.themes.map((t) => (
                <Tile
                  key={t.key}
                  to={`/puzzles/train/${t.key}`}
                  name={t.name}
                  desc={t.desc}
                  count={counts.themes.get(t.key)}
                  stat={stats.get(t.key)}
                />
              ))}
            </div>
          </section>
        ))}
    </>
  );
}

export function PuzzleOpenings() {
  const meta = usePuzzleMeta();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    if (!meta) return [];
    const { openings } = totals(meta);
    return meta.families
      .map((i) => meta.openings[i])
      .map((k) => ({ k, n: openings.get(k) ?? 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
  }, [meta]);
  const shown = q ? list.filter((x) => openingName(x.k).toLowerCase().includes(q.toLowerCase())) : list;
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Puzzles by opening</h1>
          <p className="sub">Tactics that come out of a particular opening.</p>
        </div>
      </div>
      <PuzzleNav />
      {meta === null ? (
        <NotInstalled />
      ) : (
        <section className="card">
          <div className="cardhead">
            <h2>{list.length} openings</h2>
            <Input
              type="search"
              placeholder="Filter openings"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ width: 240 }}
              aria-label="Filter openings"
            />
          </div>
          <div className="pz-themes">
            {shown.map((x) => (
              <Tile key={x.k} to={`/puzzles/train/opening:${x.k}`} name={openingName(x.k)} count={x.n} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
