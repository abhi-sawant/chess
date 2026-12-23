import { ButtonGroup } from '@/components/ui/button-group';
import { Tile } from '@/components/ui/tile';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { useUsernames } from '../useGames';
import type { GameFact } from '../db/gameFacts';
import { useGameFacts } from '../db/useGameFacts';
import {
  applyFilters,
  endings,
  monthly,
  ratingByPlatform,
  splits,
  summary,
  timeClassesByCount,
  topOpenings,
} from '../stats';
import { MIN_GAMES, preGameRatings } from '../stats/insights';
import { db, type Platform, type TimeClass } from '../db/schema';
import { MonthChart, RatingChart, SplitChart, type RatingLine } from '../charts/Charts';
import { buildReview } from '../review/buildReview';
import { loadPrefs } from '../engine/prefs';
import { formatAccuracy } from '../review/methods';
import { CLS_STYLE } from '../review/clsStyle';
import { CLS_LABEL, type Cls } from '../review/types';
import { useAccount } from '../sync/account';
import ChesscomRatings from '../ui/ChesscomRatings';
import { StatsFilterControls } from '../ui/StatsFilters';
import { useStatsFilters } from '../ui/filterStore';
import { ScrollRow } from '../ui/ScrollRow';
import DueCard from '../openings/DueCard';
import BackupCard from '../ui/BackupCard';
import Icon from '../ui/Icon';
import MiniBoard from '../ui/MiniBoard';
import { fullDate, PLATFORM_LABEL, poolLabel, QUEUE_DAYS, reviewQueue, shortDate } from '../ui/reviewQueue';

const int = (n: number) => n.toLocaleString();
const signed = (n: number) => (n > 0 ? `+${int(n)}` : n < 0 ? `−${int(-n)}` : '0');
const pct = (n: number) => `${n.toFixed(1)}%`;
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
const ACCOUNT_DASH = [undefined, '7 5', '2 4'];
const DELTA = 'inline-flex items-center gap-1 rounded-full bg-hero-line px-2.5 py-0.5 text-sm font-semibold';
const STAT_ROW = 'flex justify-between border-t border-hero-line pt-2.25';
const KPI_LABEL = 'block text-xs font-medium text-muted-foreground';
const games_ = (n: number) => `${int(n)} game${n === 1 ? '' : 's'}`;

/** The most recently played reviewed game, with its worst move; otherwise the newest loss waiting for review. */
function ContinueCard({ mine, queue }: { mine: GameFact[]; queue: GameFact[] }) {
  const account = useAccount();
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
      return buildReview(last, stored.plies, loadPrefs().method);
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
      <Card className="grid grid-cols-[176px_minmax(0,1fr)] content-start gap-x-4.5 gap-y-3.5 max-sm:grid-cols-[minmax(0,1fr)]">
        <MiniBoard
          fen={worst?.fenAfter ?? built.moves.at(-1)?.fenAfter ?? ''}
          flip={side === 'b'}
          from={worst?.uci.slice(0, 2)}
          to={worst?.uci.slice(2, 4)}
          bad={!!worst && ERR.includes(worst.cls)}
        />
        <div>
          <h3 className="m-0 text-base font-semibold">Last review: vs {last.opponent}</h3>
          <p className="text-xs text-muted-foreground">
            {last.opening.name} · you {last.myResult === 'win' ? 'won' : last.myResult === 'loss' ? 'lost' : 'drew'} as{' '}
            {last.myColor} · {PLATFORM_LABEL[last.platform]} · {shortDate(last)}
          </p>
          <div className="my-3 flex gap-4.5">
            <div>
              <b className="block text-2xl font-bold tracking-tight">{formatAccuracy(built.method, sum.accuracy)}</b>
              <span className="text-xs text-muted-foreground">your accuracy</span>
            </div>
            <div>
              <b className="block text-2xl font-bold tracking-tight">{formatAccuracy(built.method, opp.accuracy)}</b>
              <span className="text-xs text-muted-foreground">opponent</span>
            </div>
          </div>
        </div>
        {/* under the board at full width, so the card is no taller than the rating chart beside it */}
        <div className="col-span-full">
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
      <Card className="grid grid-cols-[176px_minmax(0,1fr)] gap-4.5 max-sm:grid-cols-[minmax(0,1fr)]">
        <MiniBoard fen={todoFen.fen} flip={todo.myColor === 'black'} from={todoFen.from} to={todoFen.to} />
        <div>
          <h3 className="m-0 text-base font-semibold">Review your latest loss</h3>
          <p className="text-xs text-muted-foreground">
            vs {todo.opponent} · {todo.opening.name} · {PLATFORM_LABEL[todo.platform]} · {shortDate(todo)}
          </p>
          <p className="my-3 text-sm text-muted-foreground">
            Stockfish finds the moves that cost you the game. It runs on this device
            {account ? '.' : '; nothing is uploaded.'}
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
  const { f, reset } = useStatsFilters();
  const [ratingClass, setRatingClass] = useState<TimeClass | ''>('');

  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  const games = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  // the same games with the ratings from before each game (Chess.com reports them after), for what compares ratings
  const pre = useMemo(() => preGameRatings(mine), [mine]);
  const preGames = useMemo(() => applyFilters(pre, f), [pre, f]);
  const pool = useMemo(() => (f.color ? applyFilters(mine, { ...f, color: undefined }) : games), [mine, games, f]);
  const sum = useMemo(() => summary(games), [games]);
  const classes = useMemo(() => timeClassesByCount(games), [games]);
  const rc: TimeClass | undefined =
    (ratingClass && classes.includes(ratingClass) ? ratingClass : classes[0]) || undefined;
  // one series per site and account: ratings from Chess.com, Lichess and PGN files are different pools and never merge
  const byPlatform = useMemo(
    () =>
      (rc ? ratingByPlatform(games, rc, preGames, pool) : []).map((p, i, list) => ({
        ...p,
        label: poolLabel(p),
        // a second account on a site keeps its colour, dashed
        dash: ACCOUNT_DASH[list.slice(0, i).filter((q) => q.platform === p.platform).length % ACCOUNT_DASH.length],
      })),
    [games, preGames, pool, rc],
  );
  const lines = useMemo<RatingLine[]>(
    () =>
      byPlatform.map((p) => ({
        key: p.label,
        label: p.label,
        data: p.series,
        color: PLATFORM_INK[p.platform],
        dash: p.dash,
      })),
    [byPlatform],
  );
  const multiSite = byPlatform.length > 1;
  const plottable = lines.some((l) => l.data.length > 1);
  const queue = useMemo(() => reviewQueue(mine), [mine]);
  const ends = useMemo(() => endings(games), [games]);
  const lastPlayed = useMemo(() => {
    const m = new Map<string, GameFact>();
    games.forEach((g) => {
      if ((m.get(g.opening.family)?.playedAt ?? '') < g.playedAt) m.set(g.opening.family, g);
    });
    return m;
  }, [games]);

  if (!all || !usernames)
    return (
      <>
        <PageHeader title="Overview" />
        <p className="text-sm text-muted-foreground">Loading…</p>
      </>
    );
  if (all.length === 0) {
    return (
      <Card flush>
        <EmptyState
          title="Bring in your games"
          className="pb-6"
          actions={
            <>
              <Button asChild>
                <Link to="/import">
                  <Icon name="cloud" />
                  Sync from Chess.com or Lichess
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/import#file">
                  <Icon name="import" />
                  Import a file
                </Link>
              </Button>
            </>
          }
        >
          For Chess.com, your username is all it takes. Your games are stored in this browser.
        </EmptyState>
        <p className="px-4 pb-14 text-center text-sm text-muted-foreground">
          No games yet? Try <Link to="/puzzles">puzzles</Link>, the <Link to="/openings/learn">opening trainer</Link> or
          the <Link to="/analysis">analysis board</Link>.
        </p>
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

  const lossTime = games.filter((g) => g.myResult === 'loss' && g.termination === 'timeout').length;
  const { first, last } = sum;
  const span = first && last ? { first, last } : undefined;

  return (
    <>
      <PageHeader
        title="Overview"
        end={
          span && (
            <span className="text-xs text-muted-foreground min-[961px]:max-[1360px]:hidden">
              {games_(games.length)} · {fullDate(span.first)} to {fullDate(span.last)}
            </span>
          )
        }
      >
        <StatsFilterControls mine={mine} />
      </PageHeader>
      <BackupCard games={all.length} />

      {games.length === 0 ? (
        <Card flush>
          <EmptyState
            title="No games match these filters"
            actions={
              <Button variant="outline" onClick={reset}>
                Reset filters
              </Button>
            }
          >
            Try a longer date range or another time control.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 max-[1180px]:grid-cols-[minmax(0,1fr)]">
            <Card
              role="region"
              aria-label="Rating"
              className="hero grid grid-cols-[190px_minmax(0,1fr)] gap-4.5 border-0 bg-hero px-6 pt-5.5 pb-3.5 text-hero-foreground max-sm:grid-cols-[minmax(0,1fr)]"
            >
              <div>
                <small className="text-hero-muted capitalize">{rc ?? 'Rating'} rating</small>
                {multiSite ? (
                  <div className="mt-3 grid gap-3.5">
                    {byPlatform.map((p) => (
                      <div
                        key={p.label}
                        className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5 border-t border-hero-line pt-3 first:border-t-0 first:pt-0"
                      >
                        <span className="col-span-full flex items-center gap-2 text-sm font-semibold">
                          <svg width="16" height="3" aria-hidden className="shrink-0">
                            <path
                              d="M0 1.5h16"
                              strokeWidth="3"
                              strokeDasharray={p.dash}
                              style={{ stroke: PLATFORM_INK[p.platform] }}
                            />
                          </svg>
                          {p.label}
                        </span>
                        <div className="m-0 text-4xl leading-none font-bold tracking-tight">{int(p.summary.now)}</div>
                        <span className={cn(DELTA, 'justify-self-start')}>
                          <Icon name={p.summary.change >= 0 ? 'up' : 'down'} size="sm" />
                          {signed(p.summary.change)}
                        </span>
                        <span className="col-span-full text-xs text-hero-muted">
                          Peak {int(p.summary.peak)} · {games_(p.games)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="my-2.5 text-5xl leading-none font-bold tracking-tight max-sm:text-4xl">
                      {byPlatform[0]?.summary ? int(byPlatform[0].summary.now) : '–'}
                    </div>
                    {byPlatform[0]?.summary && (
                      <span className={DELTA}>
                        <Icon name={byPlatform[0].summary.change >= 0 ? 'up' : 'down'} size="sm" />
                        {signed(byPlatform[0].summary.change)} in view
                      </span>
                    )}
                    <div className="mt-5.5 grid gap-2.5">
                      <div className={STAT_ROW}>
                        <span className="text-hero-muted">Peak</span>
                        <b>{byPlatform[0]?.summary ? int(byPlatform[0].summary.peak) : '–'}</b>
                      </div>
                      <div className={STAT_ROW}>
                        <span className="text-hero-muted">From peak</span>
                        <b>{byPlatform[0]?.summary ? signed(byPlatform[0].summary.belowPeak) : '–'}</b>
                      </div>
                      <div className={STAT_ROW}>
                        <span className="text-hero-muted">Games</span>
                        <b>{int(byPlatform[0]?.games ?? 0)}</b>
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="min-w-0">
                {classes.length > 1 && (
                  <ScrollRow active={rc ?? ''} className="mb-1 flex">
                    {/* not justify-end: a row too wide for the card could then not be scrolled to its start */}
                    <ButtonGroup aria-label="Rating time control" className="sm:ml-auto">
                      {classes.map((c) => (
                        <Button
                          key={c}
                          variant="outline"
                          size="sm"
                          aria-pressed={rc === c}
                          className={cn(
                            'border-hero-line bg-transparent font-normal text-hero-muted capitalize hover:bg-hero-line/50 hover:text-hero-foreground',
                            rc === c && 'bg-hero-line font-semibold text-hero-foreground hover:bg-hero-line',
                          )}
                          onClick={() => setRatingClass(c)}
                        >
                          {c}
                        </Button>
                      ))}
                    </ButtonGroup>
                  </ScrollRow>
                )}
                {plottable ? (
                  <RatingChart lines={lines} label={rc ?? ''} hero height={236} />
                ) : (
                  <p className="pt-15 text-center text-sm text-hero-muted">
                    Play more rated {rc} games to see a rating trend.
                  </p>
                )}
              </div>
            </Card>
            <ContinueCard mine={mine} queue={queue} />
          </div>

          <div className="grid grid-cols-4 gap-5 max-[844px]:grid-cols-2 min-[961px]:max-[1124px]:grid-cols-2 max-sm:gap-3">
            <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="bars" />
              </Tile>
              <div>
                <small className={KPI_LABEL}>Games played</small>
                <span className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">{int(sum.games)}</span>
                <em className="block text-xs font-medium text-muted-foreground not-italic">
                  {int(sum.wins)}W · {int(sum.draws)}D · {int(sum.losses)}L
                </em>
              </div>
            </Card>
            <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="trophy" />
              </Tile>
              <div>
                <small className={KPI_LABEL}>Win rate</small>
                <span className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
                  {pct(sum.winPct)}
                </span>
                <em className="block text-xs font-medium text-muted-foreground not-italic">
                  Score {pct(sum.games ? ((sum.wins + sum.draws / 2) / sum.games) * 100 : 0)}
                </em>
              </div>
            </Card>
            <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="clock" />
              </Tile>
              <div>
                <small className={KPI_LABEL}>Lost on time</small>
                <span className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
                  {sum.losses ? pct((lossTime / sum.losses) * 100) : '–'}
                </span>
                <em className="block text-xs font-medium text-muted-foreground not-italic">of losses</em>
              </div>
            </Card>
            <Card className="flex items-center gap-3.5 max-sm:gap-2.5">
              <Tile size="xl" tone="soft" className="max-sm:size-9.5">
                <Icon name="target" />
              </Tile>
              <div>
                <small className={KPI_LABEL}>Reviewed</small>
                <span className="text-2xl leading-tight font-bold tracking-tight max-sm:text-xl">
                  {int(games.filter((g) => g.reviewed).length)}
                </span>
                <em className="block text-xs font-medium text-muted-foreground not-italic">games</em>
              </div>
            </Card>
          </div>

          <DueCard />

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
                      <th title="A draw counts half">Score</th>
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
                              <i
                                className={o.games >= MIN_GAMES && o.scorePct < 45 ? 'low' : ''}
                                style={{ width: `${o.scorePct}%` }}
                              />
                            </span>
                            {pct(o.scorePct)}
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
                          {g.opening.name} · as {g.myColor} · {PLATFORM_LABEL[g.platform]} · {shortDate(g)}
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
                  <p>Opponent rating compared with yours before the game. The line marks 50%.</p>
                </div>
              </CardHeader>
              <SplitChart data={splits(preGames)} />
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
