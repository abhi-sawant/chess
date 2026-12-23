import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useDeferredValue, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, PageHeader } from '@/components/page-header';
import { useUsernames } from '../useGames';
import type { GameFact } from '../db/gameFacts';
import { retryGameFacts, useGameFacts, useGameFactsFailed } from '../db/useGameFacts';
import { dayLabel } from '../import/dates';
import {
  applyFilters,
  currentRatings,
  endings,
  monthly,
  ratingByPlatform,
  smoothRatings,
  summary,
  topOpenings,
} from '../stats';
import { change, previousPeriod, share } from '../stats/compare';
import { hasDate, localDay, monthDays } from '../stats/dates';
import { byColor, byRatingGap, MIN_GAMES, preGameRatings } from '../stats/insights';
import { db, type Game, type Platform, type TimeClass } from '../db/schema';
import { MonthChart, RatingChart, type RatingLine } from '../charts/Charts';
import { buildReview } from '../review/buildReview';
import { loadPrefs } from '../engine/prefs';
import { formatAccuracy } from '../review/methods';
import { CLS_STYLE } from '../review/clsStyle';
import { CLS_LABEL, type Cls } from '../review/types';
import { useAccount } from '../sync/account';
import ChesscomRatings from '../ui/ChesscomRatings';
import GetNewGames from '../ui/GetNewGames';
import { StatsFilterControls } from '../ui/StatsFilters';
import { filterNames, previousName, useGamesHref, useStatsFilters, writeStatsUrl } from '../ui/filterStore';
import { count_, fmtPct, games_ } from '../ui/format';
import { GamesLink, WdlLinks } from '../ui/GamesLink';
import { SubHead } from '../ui/InsightParts';
import { Kpi, KpiChange, KpiGrid } from '../ui/Kpi';
import { LoadingStats } from '../ui/LoadingStats';
import { ScoreBars, ScoreKey } from '../ui/ScoreBars';
import { ScrollRow } from '../ui/ScrollRow';
import ThisWeekCard from '../ui/ThisWeekCard';
import BackupCard from '../ui/BackupCard';
import Icon from '../ui/Icon';
import MiniBoard from '../ui/MiniBoard';
import { PLATFORM_LABEL, poolLabel, QUEUE_DAYS, reviewQueue, shortDate } from '../ui/reviewQueue';

const int = (n: number) => n.toLocaleString();
const signed = (n: number) => (n > 0 ? `+${int(n)}` : n < 0 ? `−${int(-n)}` : '0');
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
/** A small board with text beside it; the board is smaller where the card is a narrow second column. */
const BOARD_CARD =
  'grid grid-cols-[176px_minmax(0,1fr)] max-sm:grid-cols-[minmax(0,1fr)] min-[1181px]:max-[1360px]:grid-cols-[136px_minmax(0,1fr)] min-[1181px]:max-[1360px]:[&_.mini]:size-34';
const STAT_ROW = 'flex justify-between border-t border-hero-line pt-2.25';

/** Your game that was reviewed last. Newest reviews first; a few can be of games that aren't yours. */
async function lastReviewed(mine: Set<string>): Promise<Game | null> {
  const newest = () => db.reviews.orderBy('createdAt').reverse();
  const id =
    (await newest().limit(20).primaryKeys()).find((k) => mine.has(k)) ??
    (await newest().primaryKeys()).find((k) => mine.has(k));
  return (id && (await db.games.get(id))) || null;
}

/**
 * The game you reviewed last, with its worst move; otherwise the newest loss waiting for review. `all`: the page's
 * filters leave games out, which this card doesn't follow.
 */
function ContinueCard({ mine, queue, all }: { mine: GameFact[]; queue: GameFact[]; all: boolean }) {
  const account = useAccount();
  // the stats rows are slim; the two games shown here are loaded in full (moves are needed for the board)
  const ids = useMemo(() => new Set(mine.filter((g) => g.reviewed).map((g) => g.id)), [mine]);
  const last = useLiveQuery(() => lastReviewed(ids), [ids]);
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
  const todo = useLiveQuery(async () => (todoId ? ((await db.games.get(todoId)) ?? null) : null), [todoId]);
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

  // undefined: still reading. Nothing is said about reviews before that is known
  if (
    last === undefined ||
    (last && !built && (stored === undefined || stored?.gameId !== last.id)) ||
    (!built && todo === undefined)
  )
    return (
      <Card
        aria-busy
        aria-label="Loading your last review"
        className={cn(BOARD_CARD, 'content-start gap-x-4.5 gap-y-3.5')}
      >
        <Skeleton className="size-44 min-[1181px]:max-[1360px]:size-34" />
        <div className="grid content-start gap-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-10 w-1/2" />
        </div>
      </Card>
    );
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
      <Card className={cn(BOARD_CARD, 'content-start gap-x-4.5 gap-y-3.5')}>
        <MiniBoard
          fen={worst?.fenAfter ?? built.moves.at(-1)?.fenAfter ?? ''}
          flip={side === 'b'}
          from={worst?.uci.slice(0, 2)}
          to={worst?.uci.slice(2, 4)}
          bad={!!worst && ERR.includes(worst.cls)}
        />
        <div>
          <h3 className="m-0 text-base font-semibold break-words">Last review: vs {last.opponent}</h3>
          <p className="text-xs text-muted-foreground">
            {last.opening.name} · you {last.myResult === 'win' ? 'won' : last.myResult === 'loss' ? 'lost' : 'drew'} as{' '}
            {last.myColor} · {PLATFORM_LABEL[last.platform]} · {shortDate(last)}
            {all && ' · from all games'}
          </p>
          <div className="my-3 flex flex-wrap gap-4.5">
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
                  <span
                    className={cn('cls-dot', (c === 'inaccuracy' || c === 'mistake') && 'text-black')}
                    style={{ background: CLS_STYLE[c].color }}
                  >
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
      <Card className={cn(BOARD_CARD, 'gap-4.5')}>
        <MiniBoard fen={todoFen.fen} flip={todo.myColor === 'black'} from={todoFen.from} to={todoFen.to} />
        <div>
          <h3 className="m-0 text-base font-semibold">Review your latest loss</h3>
          <p className="text-xs text-muted-foreground">
            vs {todo.opponent} · {todo.opening.name} · {PLATFORM_LABEL[todo.platform]} · {shortDate(todo)}
            {all && ' · from all games'}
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
        No unreviewed losses in the {QUEUE_DAYS} days before your newest game. Open any game from Games to review it.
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
  const failed = useGameFactsFailed();
  const nav = useNavigate();
  const usernames = useUsernames();
  const { f: picked, state, set, filtered, reset } = useStatsFilters();
  // the controls answer at once; a large library follows a moment later
  const f = useDeferredValue(picked);
  const gamesOf = useGamesHref();

  const mine = useMemo(() => applyFilters(all ?? [], {}), [all]);
  const games = useMemo(() => applyFilters(all ?? [], f), [all, f]);
  const months = useMemo(() => monthly(games), [games]);
  // the same figures over the period before the one in view
  const before = useMemo(() => {
    const p = previousPeriod(f);
    const was = p && applyFilters(all ?? [], p);
    if (!p || !was) return undefined;
    const lost = (gs: GameFact[]) => gs.filter((g) => g.myResult === 'loss');
    const first = mine.find(hasDate);
    return {
      name: p,
      // games missing at the start of the library would read as games not played
      games:
        first && localDay(first.playedAt) <= p.from ? { delta: games.length - was.length, sure: false } : undefined,
      won: change(
        share(games, (g) => g.myResult === 'win'),
        share(was, (g) => g.myResult === 'win'),
      ),
      lostOnTime: change(
        share(lost(games), (g) => g.termination === 'timeout'),
        share(lost(was), (g) => g.termination === 'timeout'),
      ),
    };
  }, [all, mine, games, f]);
  // the same games with the ratings from before each game (Chess.com reports them after), for what compares ratings
  const pre = useMemo(() => preGameRatings(mine), [mine]);
  const preGames = useMemo(() => applyFilters(pre, f), [pre, f]);
  const pool = useMemo(() => (f.color ? applyFilters(mine, { ...f, color: undefined }) : games), [mine, games, f]);
  const sum = useMemo(() => summary(games), [games]);
  // the time controls you have a rating in, whatever time control is picked: one tile each
  const tiles = useMemo(() => currentRatings(applyFilters(mine, { ...f, timeClass: undefined })), [mine, f]);
  const rc: TimeClass | undefined = f.timeClass ?? tiles[0]?.timeClass;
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
        smooth: smoothRatings(p.series),
        color: PLATFORM_INK[p.platform],
        dash: p.dash,
      })),
    [byPlatform],
  );
  const multiSite = byPlatform.length > 1;
  const smoothed = lines.some((l) => l.smooth);
  const plottable = lines.some((l) => l.data.length > 1);
  const queue = useMemo(() => reviewQueue(mine), [mine]);
  const ends = useMemo(() => endings(games), [games]);
  // the openings you choose as White and the ones you meet as Black are different questions
  const openings = useMemo(
    () =>
      (['white', 'black'] as const).flatMap((color) => {
        const own = games.filter((g) => g.myColor === color);
        const rows = topOpenings(own, f.color ? 10 : 5).map((o) => ({
          ...o,
          last: own.reduce<GameFact | undefined>(
            (a, g) => (g.opening.family === o.name && (!a || g.playedAt > a.playedAt) ? g : a),
            undefined,
          ),
        }));
        return rows.length ? [{ color, rows }] : [];
      }),
    [games, f],
  );
  const byStrength = useMemo(() => ({ color: byColor(preGames), gap: byRatingGap(preGames) }), [preGames]);

  if (!all || !usernames)
    return (
      <>
        <PageHeader title="Overview" />
        <LoadingStats failed={failed} retry={retryGameFacts} />
      </>
    );
  if (all.length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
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
            No games yet? Try <Link to="/puzzles">puzzles</Link>, the <Link to="/openings/learn">opening trainer</Link>{' '}
            or the <Link to="/analysis">analysis board</Link>.
          </p>
        </Card>
      </>
    );
  }
  if (mine.length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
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
      </>
    );
  }

  const lossTime = games.filter((g) => g.myResult === 'loss' && g.termination === 'timeout').length;
  const reviewed = games.filter((g) => g.reviewed).length;
  const { first, last } = sum;
  const from = before && previousName(state.range, before.name);
  const span = first && last ? { first, last } : undefined;

  return (
    <>
      <PageHeader
        title="Overview"
        end={
          <>
            {span && (
              <span className="text-xs text-muted-foreground min-[961px]:max-[1360px]:hidden">
                {games_(games.length)} · {dayLabel(span.first)}
                {dayLabel(span.first) !== dayLabel(span.last) && ` to ${dayLabel(span.last)}`}
              </span>
            )}
            <GetNewGames />
          </>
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
            You have no games for: {filterNames(state)}.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-5 max-[1180px]:grid-cols-[minmax(0,1fr)]">
            <Card
              role="region"
              aria-label={byPlatform.length ? 'Rating' : 'Results'}
              className="hero grid grid-cols-[190px_minmax(0,1fr)] gap-4.5 border-0 bg-hero px-6 pt-5.5 pb-3.5 text-hero-foreground max-sm:grid-cols-[minmax(0,1fr)]"
            >
              <div>
                <small className="inline-block text-hero-muted first-letter:uppercase">
                  {byPlatform.length ? `${rc} rating` : 'Your score'}
                </small>
                {!byPlatform.length ? (
                  <>
                    <div className="my-2.5 text-5xl leading-none font-bold tracking-tight max-sm:text-4xl">
                      {fmtPct(((sum.wins + sum.draws / 2) / sum.games) * 100)}
                    </div>
                    <div className="mt-5.5 grid gap-2.5">
                      {(
                        [
                          ['Won', sum.wins, 'win'],
                          ['Drawn', sum.draws, 'draw'],
                          ['Lost', sum.losses, 'loss'],
                        ] as const
                      ).map(([label, n, result]) => (
                        <div key={label} className={STAT_ROW}>
                          <span className="text-hero-muted">{label}</span>
                          <b>
                            <GamesLink n={n} to={gamesOf({ result })} />
                          </b>
                        </div>
                      ))}
                    </div>
                  </>
                ) : multiSite ? (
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
                      {int(byPlatform[0].summary.now)}
                    </div>
                    <span className={DELTA}>
                      <Icon name={byPlatform[0].summary.change >= 0 ? 'up' : 'down'} size="sm" />
                      {signed(byPlatform[0].summary.change)} in view
                    </span>
                    <div className="mt-5.5 grid gap-2.5">
                      <div className={STAT_ROW}>
                        <span className="text-hero-muted">Peak</span>
                        <b>{int(byPlatform[0].summary.peak)}</b>
                      </div>
                      <div className={STAT_ROW}>
                        <span className="text-hero-muted">From peak</span>
                        <b>{signed(byPlatform[0].summary.belowPeak)}</b>
                      </div>
                      <div className={STAT_ROW}>
                        <span className="text-hero-muted">Games</span>
                        <b>{int(byPlatform[0].games)}</b>
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="min-w-0">
                {tiles.length > 1 && (
                  <ScrollRow active={rc ?? ''} className="mb-1 flex">
                    {/* not justify-end: a row too wide for the card could then not be scrolled to its start */}
                    <div role="group" aria-label="Time control" className="flex gap-1.5 sm:ml-auto">
                      {tiles.map((t) => (
                        <Button
                          key={t.timeClass}
                          variant="outline"
                          aria-pressed={rc === t.timeClass}
                          title={`${poolLabel(t)} rating. ${f.timeClass === t.timeClass ? 'Show all time controls' : `Show only ${t.timeClass} games`}`}
                          className={cn(
                            'h-auto flex-col items-start gap-0 border-hero-line bg-transparent px-3 py-1.5 text-hero-foreground hover:bg-hero-line/50 hover:text-hero-foreground',
                            rc === t.timeClass && 'bg-hero-line hover:bg-hero-line',
                          )}
                          onClick={() => set({ timeClass: f.timeClass === t.timeClass ? undefined : t.timeClass })}
                        >
                          <span className="text-xs font-normal text-hero-muted capitalize">{t.timeClass}</span>
                          <b className="leading-tight tabular-nums">{int(t.rating)}</b>
                        </Button>
                      ))}
                    </div>
                  </ScrollRow>
                )}
                {plottable ? (
                  <>
                    <RatingChart lines={lines} label={rc ?? ''} hero height={236} />
                    {smoothed && (
                      <p className="mt-1 text-right text-xs text-hero-muted">
                        Bold line: smoothed. Thin line: your rating each day.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="pt-15 text-center text-sm text-hero-muted max-sm:pt-5">
                    {byPlatform.length
                      ? `Play more rated ${rc} games to see a rating trend.`
                      : 'These games have no ratings, so there is no rating to follow.'}
                  </p>
                )}
              </div>
            </Card>
            <ContinueCard mine={mine} queue={queue} all={filtered} />
          </div>

          <KpiGrid>
            <Kpi
              icon="bars"
              label="Games played"
              value={int(sum.games)}
              to={gamesOf()}
              sub={<WdlLinks of={sum} hrefOf={(result) => gamesOf({ result })} />}
              change={<KpiChange change={before?.games} from={from} better={null} digits={0} />}
            />
            <Kpi
              icon="trophy"
              label="Win rate"
              value={fmtPct(sum.winPct)}
              to={sum.wins ? gamesOf({ result: 'win' }) : undefined}
              sub={`Score ${fmtPct(((sum.wins + sum.draws / 2) / sum.games) * 100)}`}
              change={<KpiChange change={before?.won} from={from} />}
            />
            <Kpi
              icon="clock"
              label="Lost on time"
              value={sum.losses ? fmtPct((lossTime / sum.losses) * 100) : '–'}
              to={lossTime ? gamesOf({ result: 'loss', ending: 'timeout' }) : undefined}
              sub={`${int(lossTime)} of ${count_(sum.losses, 'loss', 'losses')}`}
              change={<KpiChange change={before?.lostOnTime} from={from} better="down" />}
            />
            <Kpi
              icon="target"
              label="Reviewed"
              value={int(reviewed)}
              to={reviewed ? gamesOf({ review: 'reviewed' }) : undefined}
              sub={reviewed === 1 ? 'game' : 'games'}
            />
          </KpiGrid>

          <ThisWeekCard losses={queue.length} />

          <ChesscomRatings usernames={usernames} />

          <div className="ov-r3">
            <Card flush>
              <CardHeader>
                <div>
                  <h2>Openings</h2>
                  <p>The ones you play most</p>
                </div>
                <Link to="/openings" className="link">
                  See all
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
                  {openings.map(({ color, rows }) => (
                    <tbody key={color}>
                      <tr>
                        <th colSpan={4} scope="rowgroup" className="c-full max-sm:border-0 max-sm:p-0">
                          As {color === 'white' ? 'White' : 'Black'}
                        </th>
                      </tr>
                      {rows.map((o) => (
                        <tr
                          key={o.name}
                          className="clickrow"
                          onClick={() =>
                            void nav(
                              `/openings?${writeStatsUrl(new URLSearchParams({ sel: o.name }), { ...state, color })}`,
                            )
                          }
                        >
                          <td className="c-main wrap-anywhere">
                            <span className="eco">{o.eco || '–'}</span>
                            {o.name}
                          </td>
                          <td className="c-end">
                            {int(o.games)}
                            <span className="only-sm"> {o.games === 1 ? 'game' : 'games'}</span>
                          </td>
                          <td className="c-full c-bar">
                            <div className="prog">
                              <span className="tr">
                                <i
                                  className={o.games >= MIN_GAMES && o.scorePct < 45 ? 'low' : ''}
                                  style={{ width: `${o.scorePct}%` }}
                                />
                              </span>
                              {fmtPct(o.scorePct)}
                            </div>
                          </td>
                          <td className="hide-sm">{o.last && dayLabel(o.last)}</td>
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
              </div>
            </Card>
            <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-5">
              <Card>
                <CardHeader>
                  <div>
                    <h2>To review</h2>
                    <p>
                      Losses in the {QUEUE_DAYS} days before your newest game{filtered && ', from all games'}
                    </p>
                  </div>
                  {queue.length > 0 && (
                    <Link to="/games?review=todo" className="link">
                      See all {queue.length}
                    </Link>
                  )}
                </CardHeader>
                {queue.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No recent losses left to review.</p>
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
              <Card flush>
                <CardHeader>
                  <div>
                    <h2>How games end</h2>
                  </div>
                </CardHeader>
                <div className="tw">
                  <table>
                    <thead>
                      <tr>
                        <th>Ending</th>
                        <th>You won</th>
                        <th>You lost</th>
                        <th>Drawn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ends.map((r) => (
                        <tr key={r.ending}>
                          <td>{r.ending}</td>
                          {(
                            [
                              ['win', r.won],
                              ['loss', r.lost],
                              ['draw', r.drawn],
                            ] as const
                          ).map(([result, n]) => (
                            <td key={result}>
                              <GamesLink n={n} to={gamesOf({ result, ending: r.key })} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </div>

          <Card>
            <CardHeader>
              <div>
                <h2>Score by colour and opponent</h2>
                <p>A draw counts half. Opponents&apos; ratings are compared with yours before the game.</p>
              </div>
            </CardHeader>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 min-[1181px]:grid-cols-2">
              <div>
                <SubHead>By colour</SubHead>
                <ScoreBars rows={byStrength.color} gamesOf={(r) => gamesOf({ color: r.key as 'white' | 'black' })} />
                <ScoreKey />
              </div>
              <div className="max-[1180px]:mt-5">
                <SubHead>By opponent&apos;s rating</SubHead>
                <ScoreBars rows={byStrength.gap} />
              </div>
            </div>
          </Card>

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
            <MonthChart
              data={months}
              onPick={(month) => {
                // no wider than the dates in view, which can start or end inside the month
                const days = monthDays(month);
                void nav(
                  gamesOf({
                    from: f.from && f.from > days.from ? f.from : days.from,
                    to: f.to && f.to < days.to ? f.to : days.to,
                  }),
                );
              }}
            />
          </Card>
        </>
      )}
    </>
  );
}
