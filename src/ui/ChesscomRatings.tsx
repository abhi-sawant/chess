import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { db, type ChesscomStatsRow, type UsernameEntry } from '../db/schema';
import type { ChesscomStats, StatsMode } from '../import/chesscom';

const MODES: [keyof ChesscomStats, string][] = [
  ['chess_rapid', 'Rapid'],
  ['chess_blitz', 'Blitz'],
  ['chess_bullet', 'Bullet'],
  ['chess_daily', 'Daily'],
  ['chess960_daily', 'Daily 960'],
];
const int = (n: number) => n.toLocaleString();
const day = (unix: number) =>
  new Date(unix * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function Card({ row }: { row: ChesscomStatsRow }) {
  const d = row.data;
  const modes = MODES.map(([k, label]) => [label, d[k] as StatsMode | undefined] as const).filter(
    ([, m]) => m?.last || m?.record,
  );
  const extras = [
    d.tactics?.highest && `Puzzles best ${int(d.tactics.highest.rating)}`,
    d.puzzle_rush?.best && `Puzzle Rush best ${int(d.puzzle_rush.best.score)}`,
    d.fide && `FIDE ${int(d.fide)}`,
  ].filter(Boolean);
  return (
    <section className="card flush">
      <div className="cardhead">
        <div>
          <h2>Chess.com ratings</h2>
          <p>
            As Chess.com reports them for {row.username}, all games included · updated{' '}
            {new Date(row.fetchedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
          </p>
        </div>
        <Link to="/import" className="link">
          Sync again
        </Link>
      </div>
      {modes.length === 0 ? (
        <p className="muted" style={{ padding: '0 20px 16px' }}>
          No rated games on Chess.com yet.
        </p>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>Time control</th>
                <th>Rating</th>
                <th>Best</th>
                <th className="hide-sm">Record (W / D / L)</th>
              </tr>
            </thead>
            <tbody>
              {modes.map(([label, m]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>
                    <b>{m?.last ? int(m.last.rating) : '–'}</b>
                  </td>
                  <td>
                    {m?.best ? (
                      <>
                        {int(m.best.rating)} <span className="muted">{day(m.best.date)}</span>
                      </>
                    ) : (
                      '–'
                    )}
                  </td>
                  <td className="hide-sm">
                    {m?.record ? `${int(m.record.win)} / ${int(m.record.draw)} / ${int(m.record.loss)}` : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {extras.length > 0 && (
        <p className="muted" style={{ padding: '10px 20px 16px' }}>
          {extras.join(' · ')}
        </p>
      )}
    </section>
  );
}

/** Ratings from Chess.com's /stats for each synced username that is still in Settings. */
export default function ChesscomRatings({ usernames }: { usernames: UsernameEntry[] }) {
  const rows = useLiveQuery(() => db.chesscomStats.toArray(), []);
  const mine = new Set(usernames.filter((u) => u.platform === 'chesscom').map((u) => u.name.toLowerCase()));
  const shown = rows?.filter((r) => mine.has(r.username)) ?? [];
  return (
    <>
      {shown.map((r) => (
        <Card key={r.username} row={r} />
      ))}
    </>
  );
}
