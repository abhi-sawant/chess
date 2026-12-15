import { Chip, ChipSelect } from '@/components/ui/chip';
import { Tile } from '@/components/ui/tile';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { EmptyState, PageHeader } from '@/components/page-header';
import { useUsernames } from '../useGames';
import type { GameFact } from '../db/gameFacts';
import { useGameFacts } from '../db/useGameFacts';
import {
  applyFilters,
  endings,
  monthly,
  ratingByPlatform,
  ratingSummary,
  splits,
  summary,
  timeClassesByCount,
  topOpenings,
  type Filters,
} from '../stats';
import { db, type Platform, type TimeClass } from '../db/schema';
import { MonthChart, RatingChart, SplitChart, type RatingLine } from '../charts/Charts';
import { buildReview } from '../review/buildReview';
import { CLS_STYLE } from '../review/clsStyle';
import { CLS_LABEL, type Cls } from '../review/types';
import ChesscomRatings from '../ui/ChesscomRatings';
import Icon from '../ui/Icon';
import MiniBoard from '../ui/MiniBoard';
import { PLATFORM_LABEL, QUEUE_DAYS, reviewQueue, shortDate } from '../ui/reviewQueue';

const int = (n: number) => n.toLocaleString();
const signed = (n: number) => (n > 0 ? `+${int(n)}` : n < 0 ? `−${int(-n)}` : '0');
const pct = (n: number) => `${n.toFixed(1)}%`;
const RANGES = [
  ['', 'All time'],
  ['30', 'Last 30 days'],
  ['90', 'Last 3 months'],
  ['365', 'Last 12 months'],
] as const;
const ERR: Cls[] = ['blunder', 'mistake', 'miss', 'inaccuracy'];
const PLURAL: Partial<Record<Cls, string>> = {
  blunder: 'blunders',
  mistake: 'mistakes',
  miss: 'misses',
  inaccuracy: 'inaccuracies',
};
/** Line colours on the green hero card: Chess.com white, Lichess amber, PGN sky. Names label them too. */
const PLATFORM_INK: Record<Platform, string> = {
  chesscom: 'var(--hero-fg)',
  lichess: 'var(--plat-lichess)',
  other: 'var(--plat-other)',
};
const games_ = (n: number) => `${int(n)} game${n === 1 ? '' : 's'}`;

function daysAgo(n: number) {
  return new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
}

/** The most recently played reviewed game, with its worst move; otherwise the newest loss waiting for review. */
function ContinueCard({ mine, queue }: { mine: GameFact[]; queue: GameFact[] }) {
  // the stats rows are slim; the two games shown here are loaded in full (moves are needed for the board)
  const lastId = useMemo(
    () =>
      mine
        .filter((g) => g.reviewed)
        .reduce<GameFact | undefined>((a, g) => (!a || g.playedAt > a.playedAt ? g : a), undefined)?.id,
    [mine],
  );
  const last = useLiveQuery(async () => (lastId ? await db.games.get(lastId) : undefined), [lastId]);
  const stored = useLiveQuery(async () => (last ? ((await db.reviews.get(last.id)) ?? null) : null), [last?.id]);
  const built = useMemo(() => {
    if (!last || !stored) return undefined;
    try {
      return buildReview(last, stored.plies);
    } catch {
      return undefined;
    }
  }, [last, stored]);
  const todoId = queue[0]?.id;
  const todo = useLiveQuery(async () => (todoId ? await db.games.get(todoId) : undefined), [todoId]);
  const todoFen = useMemo(() => {
    if (!todo) return undefined;
    const c = new Chess();
    try {
      for (const m of todo.moves) c.move(m);
    } catch {
      /* keep what replayed */
    }
    const h = c.history({ verbose: true }).at(-1);
    return { fen: c.fen(), from: h?.from, to: h?.to };
  }, [todo]);

  if (last && built) {
    const side = last.myColor === 'black' ? 'b' : 'w';
    const sum = side === 'w' ? built.white : built.black;
    const opp = side === 'w' ? built.black : built.white;
    const worst = built.moves
      .filter((m) => m.color === side)
      .reduce(
        (a, m) => (m.loss > a.loss ? m : a),
        built.moves.find((m) => m.color === side)!,
      );
    const errs = ERR.filter((c) => sum.counts[c]);
    return (
      <Card className="continue">
        <MiniBoard
          fen={worst?.fenAfter ?? built.moves.at(-1)?.fenAfter ?? ''}
          flip={side === 'b'}
          from={worst?.uci.slice(0, 2)}
          to={worst?.uci.slice(2, 4)}
          bad={!!worst && ERR.includes(worst.cls)}
        />
        <div>
          <h3>Last review: vs {last.opponent}</h3>
          <p className="text-xs text-muted-foreground">
            {last.opening.name} · you {last.myResult === 'win' ? 'won' : last.myResult === 'loss' ? 'lost' : 'drew'} as{' '}
            {last.myColor} · {PLATFORM_LABEL[last.platform]} · {shortDate(last.playedAt)}
          </p>
          <div className="acc">
            <div>
              <b>{sum.accuracy.toFixed(1)}</b>
              <span>your accuracy</span>
            </div>
            <div>
              <b>{opp.accuracy.toFixed(1)}</b>
              <span>opponent</span>
            </div>
          </div>
          {errs.length > 0 && (
            <div className="clsrow">
              {errs.map((c) => (
                <span key={c}>
                  <span className="cls-dot" style={{ background: CLS_STYLE[c].color }}>
                    {CLS_STYLE[c].glyph}
                  </span>
                  {sum.counts[c]} {sum.counts[c] > 1 ? PLURAL[c] : CLS_LABEL[c].toLowerCase()}
                </span>
              ))}
            </div>
          )}
          {worst && ERR.includes(worst.cls) && worst.bestSan && (
            <p className="mb-3 text-sm text-muted-foreground">
              Move {Math.ceil(worst.ply / 2)}
              {worst.color === 'b' ? '…' : '.'} {worst.san} was the biggest {CLS_LABEL[worst.cls].toLowerCase()}. Best
              was {worst.bestSan}.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild>
              <Link to={`/game/${last.id}/review`}>
                <Icon name="retry" />
                Open review
              </Link>
            </Button>
            {todo && (
              <Button asChild variant="outline">
                <Link to={`/game/${todo.id}/review`}>Next loss</Link>
              </Button>
            )}
          </div>
        </div>
      </Card>
    );
  }
  if (todo && todoFen) {
    return (
      <Card className="continue">
        <MiniBoard fen={todoFen.fen} flip={todo.myColor === 'black'} from={todoFen.from} to={todoFen.to} />
        <div>
          <h3>Review your latest loss</h3>
          <p className="text-xs text-muted-foreground">
            vs {todo.opponent} · {todo.opening.name} · {PLATFORM_LABEL[todo.platform]} · {shortDate(todo.playedAt)}
          </p>
          <p className="my-3 text-sm text-muted-foreground">
            Stockfish finds the moves that cost you the game. It runs on this device; nothing is uploaded.
          </p>
          <Button asChild>
            <Link to={`/game/${todo.id}/review`}>
              <Icon name="review" />
              Start review
            </Link>
          </Button>
        </div>
      </Card>
    );
  }
  return (
    <Card className="grid content-center gap-2">
      <h2>Nothing waiting for review</h2>
      <p className="text-sm text-muted-foreground">
        No unreviewed losses in the last {QUEUE_DAYS} days. Open any game from Games to review it.
      </p>
      <div>
        <Button asChild variant="outline">
          <Link to="/games">Browse games</Link>
        </Button>
      </div>
    </Card>
  );
}

export default function Dashboard() {
  const all = useGameFacts();
  const nav = useNavigate();
  const usernames = useUsernames();
  const [f, setF] = useState<Filters>({});
  const [range, setRange] = useState('');
  const [ratingClass, setRatingClass] = useState<TimeClass | ''>('');

  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  const games = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  const sum = useMemo(() => summary(games), [games]);
  const classes = useMemo(() => timeClassesByCount(games), [games]);
  const rc: TimeClass | undefined =
    (ratingClass && classes.includes(ratingClass) ? ratingClass : classes[0]) || undefined;
  // one series per site: ratings from Chess.com, Lichess and PGN files are different pools and never merge
  const byPlatform = useMemo(
    () =>
      (rc ? ratingByPlatform(games, rc) : []).map((p) => ({
        ...p,
        summary: ratingSummary(p.series),
        label: PLATFORM_LABEL[p.platform],
      })),
    [games, rc],
  );
  const lines = useMemo<RatingLine[]>(
    () => byPlatform.map((p) => ({ key: p.platform, label: p.label, data: p.series, color: PLATFORM_INK[p.platform] })),
    [byPlatform],
  );
  const multiSite = byPlatform.length > 1;
  const plottable = lines.some((l) => l.data.length > 1);
  const queue = useMemo(() => reviewQueue(mine), [mine]);
  const ends = useMemo(() => endings(games), [games]);
  const lastPlayed = useMemo(() => {
    const m = new Map<string, string>();
    games.forEach((g) => {
      if ((m.get(g.opening.family) ?? '') < g.playedAt) m.set(g.opening.family, g.playedAt);
    });
    return m;
  }, [games]);

  if (!all || !usernames) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (all.length === 0) {
    return (
      <Card flush>
        <EmptyState
          title="Bring in your games"
          actions={
            <Button asChild>
              <Link to="/import">
                <Icon name="import" />
                Import games
              </Link>
            </Button>
          }
        >
          Paste or drop a PGN, a Chess.com month or a full Chess.com export. Everything stays in this browser.
        </EmptyState>
      </Card>
    );
  }
  if (mine.length === 0) {
    return (
      <Card flush>
        <EmptyState
          title={`${int(all.length)} games imported, none matched to you yet`}
          actions={
            <Button asChild>
              <Link to="/settings">Add usernames</Link>
            </Button>
          }
        >
          Add your username for each site so the app knows which side you played.
        </EmptyState>
      </Card>
    );
  }

  const platforms = [...new Set(mine.map((g) => g.platform))] as Platform[];
  const allClasses = timeClassesByCount(mine);
  const set = (k: keyof Filters, v: string) => setF((p) => ({ ...p, [k]: v || undefined }));
  const pickRange = (v: string) => {
    setRange(v);
    setF((p) => ({ ...p, from: v ? daysAgo(+v) : undefined, to: undefined }));
  };
  const filtered = !!(f.platform || f.timeClass || f.color || range);
  const lossTime = games.filter((g) => g.myResult === 'loss' && g.termination === 'timeout').length;
  const sites = platforms.map((p) => PLATFORM_LABEL[p]).join(' and ');

  return (
    <>
      <PageHeader
        title="Overview"
        sub={
          <>
            {games_(mine.length)} on {sites} · {shortDate(summary(mine).first!)} {summary(mine).first!.slice(0, 4)} to{' '}
            {shortDate(summary(mine).last!)} {summary(mine).last!.slice(0, 4)}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
        <Chip on={!f.timeClass} onClick={() => set('timeClass', '')}>
          All time controls
        </Chip>
        {allClasses.map((c) => (
          <Chip key={c} on={f.timeClass === c} className="capitalize" onClick={() => set('timeClass', c)}>
            {c}
          </Chip>
        ))}
        {platforms.length > 1 && (
          <ChipSelect
            on={!!f.platform}
            value={f.platform ?? ''}
            onChange={(e) => set('platform', e.target.value)}
            aria-label="Platform"
          >
            <option value="">All sites</option>
            {platforms.map((p) => (
              <option key={p} value={p}>
                {PLATFORM_LABEL[p]}
              </option>
            ))}
          </ChipSelect>
        )}
        <ChipSelect
          on={!!f.color}
          value={f.color ?? ''}
          onChange={(e) => set('color', e.target.value)}
          aria-label="Colour"
        >
          <option value="">Both colours</option>
          <option value="white">As White</option>
          <option value="black">As Black</option>
        </ChipSelect>
        <ChipSelect on={!!range} value={range} onChange={(e) => pickRange(e.target.value)} aria-label="Date range">
          {RANGES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </ChipSelect>
        {filtered && (
          <Button
            variant="link"
            onClick={() => {
              setF({});
              setRange('');
            }}
          >
            Reset
          </Button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">{games_(games.length)} in view</span>
      </div>

      {games.length === 0 ? (
        <Card flush>
          <EmptyState
            title="No games match these filters"
            actions={
              <Button
                variant="outline"
                onClick={() => {
                  setF({});
                  setRange('');
                }}
              >
                Reset filters
              </Button>
            }
          >
            Try a longer date range or another time control.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="ov-r1">
            <Card
              role="region"
              aria-label="Rating"
              className="hero ratingcard border-0 bg-hero px-6 pt-5.5 pb-3.5 text-hero-foreground"
            >
              <div>
                <small className="capitalize">{rc ?? 'Rating'} rating</small>
                {multiSite ? (
                  <div className="sites">
                    {byPlatform.map((p) => (
                      <div key={p.platform} className="site">
                        <span className="who">
                          <i style={{ background: PLATFORM_INK[p.platform] }} />
                          {p.label}
                        </span>
                        <div className="num">{p.summary ? int(p.summary.now) : '–'}</div>
                        {p.summary && (
                          <span className="delta">
                            <Icon name={p.summary.change >= 0 ? 'up' : 'down'} size="sm" />
                            {signed(p.summary.change)}
                          </span>
                        )}
                        <span className="meta">
                          Peak {p.summary ? int(p.summary.peak) : '–'} · {games_(p.games)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="num">{byPlatform[0]?.summary ? int(byPlatform[0].summary.now) : '–'}</div>
                    {byPlatform[0]?.summary && (
                      <span className="delta">
                        <Icon name={byPlatform[0].summary.change >= 0 ? 'up' : 'down'} size="sm" />
                        {signed(byPlatform[0].summary.change)} in view
                      </span>
                    )}
                    <div className="stats">
                      <div>
                        <span>Peak</span>
                        <b>{byPlatform[0]?.summary ? int(byPlatform[0].summary.peak) : '–'}</b>
                      </div>
                      <div>
                        <span>From peak</span>
                        <b>{byPlatform[0]?.summary ? signed(byPlatform[0].summary.belowPeak) : '–'}</b>
                      </div>
                      <div>
                        <span>Games</span>
                        <b>{int(byPlatform[0]?.games ?? 0)}</b>
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="min-w-0">
                {classes.length > 1 && (
                  <div className="tc">
                    <ToggleGroup
                      type="single"
                      value={rc ?? ''}
                      onValueChange={(v) => v && setRatingClass(v as TimeClass)}
                      role="group"
                      aria-label="Rating time control"
                      className="border-hero-line bg-transparent"
                    >
                      {classes.map((c) => (
                        <ToggleGroupItem
                          key={c}
                          value={c}
                          className="border-hero-line text-hero-muted capitalize hover:bg-hero-line/50 data-[state=on]:bg-hero-line data-[state=on]:text-hero-foreground"
                        >
                          {c}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </div>
                )}
                {plottable ? (
                  <RatingChart lines={lines} label={rc ?? ''} hero height={236} />
                ) : (
                  <p className="pt-15 text-center text-sm text-hero-muted">
                    Play more {rc} games to see a rating trend.
                  </p>
                )}
              </div>
            </Card>
            <ContinueCard mine={mine} queue={queue} />
          </div>

          <div className="kpis">
            <Card className="kpi">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="bars" />
              </Tile>
              <div>
                <small>Games played</small>
                <span className="v">{int(sum.games)}</span>
                <em className="text-xs text-muted-foreground">
                  {int(sum.wins)}W · {int(sum.draws)}D · {int(sum.losses)}L
                </em>
              </div>
            </Card>
            <Card className="kpi">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="trophy" />
              </Tile>
              <div>
                <small>Win rate</small>
                <span className="v">{pct(sum.winPct)}</span>
                <em className="text-xs text-muted-foreground">
                  Score {pct(sum.games ? ((sum.wins + sum.draws / 2) / sum.games) * 100 : 0)}
                </em>
              </div>
            </Card>
            <Card className="kpi">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="clock" />
              </Tile>
              <div>
                <small>Lost on time</small>
                <span className="v">{sum.losses ? pct((lossTime / sum.losses) * 100) : '–'}</span>
                <em className="text-xs text-muted-foreground">of losses</em>
              </div>
            </Card>
            <Card className="kpi">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="target" />
              </Tile>
              <div>
                <small>Reviewed</small>
                <span className="v">{int(games.filter((g) => g.reviewed).length)}</span>
                <em className="text-xs text-muted-foreground">games</em>
              </div>
            </Card>
          </div>

          <ChesscomRatings usernames={usernames} />

          <div className="ov-r3">
            <Card flush>
              <CardHeader>
                <div>
                  <h2>Openings</h2>
                  <p>Named from the positions reached</p>
                </div>
                <Link to="/openings" className="link">
                  Open explorer
                </Link>
              </CardHeader>
              <div className="tw">
                <table className="cards">
                  <thead>
                    <tr>
                      <th>Opening</th>
                      <th>Games</th>
                      <th>Win rate</th>
                      <th className="hide-sm">Last played</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topOpenings(games, 6).map((o) => (
                      <tr
                        key={o.name}
                        className="clickrow"
                        onClick={() => void nav(`/openings?sel=${encodeURIComponent(o.name)}`)}
                      >
                        <td className="c-main">
                          <span className="eco">{o.eco || '—'}</span>
                          {o.name}
                        </td>
                        <td className="c-end">
                          {int(o.games)}
                          <span className="only-sm"> games</span>
                        </td>
                        <td className="c-full c-bar">
                          <div className="prog">
                            <span className="tr">
                              <i className={o.winPct < 45 ? 'low' : ''} style={{ width: `${o.winPct}%` }} />
                            </span>
                            {pct(o.winPct)}
                          </div>
                        </td>
                        <td className="hide-sm">{lastPlayed.get(o.name) ? shortDate(lastPlayed.get(o.name)!) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card>
              <CardHeader>
                <div>
                  <h2>To review</h2>
                  <p>Losses from the last {QUEUE_DAYS} days</p>
                </div>
                {queue.length > 0 && (
                  <Link to="/games?review=todo" className="link">
                    See all {queue.length}
                  </Link>
                )}
              </CardHeader>
              {queue.length === 0 ? (
                <p className="text-sm text-muted-foreground">Every recent loss has been reviewed.</p>
              ) : (
                <div className="timeline">
                  {queue.slice(0, 5).map((g) => (
                    <Link key={g.id} to={`/game/${g.id}/review`} className="ev">
                      <span className="o loss" />
                      <div>
                        <b>
                          Lost to {g.opponent}
                          {g.oppRating ? ` (${g.oppRating})` : ''}
                        </b>
                        <small>
                          {g.opening.name} · as {g.myColor} · {PLATFORM_LABEL[g.platform]} · {shortDate(g.playedAt)}
                        </small>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="grid2">
            <Card>
              <CardHeader>
                <div>
                  <h2>Win rate by colour and opponent</h2>
                  <p>Opponent rating compared with yours. The line marks 50%.</p>
                </div>
              </CardHeader>
              <SplitChart data={splits(games)} />
            </Card>
            <Card flush>
              <CardHeader>
                <div>
                  <h2>How games end</h2>
                  <p>Decisive games only</p>
                </div>
              </CardHeader>
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>Ending</th>
                      <th>You won</th>
                      <th>You lost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ends.map((r) => (
                      <tr key={r.ending}>
                        <td>{r.ending}</td>
                        <td>{int(r.won)}</td>
                        <td>{int(r.lost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div>
                <h2>Games per month</h2>
              </div>
              <div className="key m-0 text-xs text-muted-foreground">
                <span>
                  <i style={{ background: 'var(--ok)' }} />
                  Won
                </span>
                <span>
                  <i style={{ background: 'var(--draw)' }} />
                  Drawn
                </span>
                <span>
                  <i style={{ background: 'var(--bad)' }} />
                  Lost
                </span>
              </div>
            </CardHeader>
            <MonthChart data={monthly(games)} />
          </Card>
        </>
      )}
    </>
  );
}
