import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { db } from '../db/schema';
import { useGameFacts } from '../db/useGameFacts';
import { useReviewFacts } from '../db/useReviewFacts';
import { loadPrefs } from '../engine/prefs';
import { dayLabel } from '../import/dates';
import { REVIEW_FACTS_VERSION } from '../review/types';
import { joinReviews } from '../stats/reviewInsights';
import { count_ } from '../ui/format';
import Icon from '../ui/Icon';
import MiniBoard from '../ui/MiniBoard';
import { ShowAll } from '../ui/ShowAll';
import { ENDGAME_GROUPS, ENDGAMES } from './endgames';
import { fenAfter, playDrillHref, playGameHref, type Goal, type Side } from './play';
import { spoiledEndgames, spoiledId } from './spoiled';
import { usePlayStore, type EndgameResult } from './store';
import { PageHeader } from '@/components/page-header';
import { Card, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** Own endgames shown before "Show all". */
const FIRST = 6;
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-2.5';

function Tile({
  to,
  fen,
  side,
  goal,
  name,
  sub,
  result,
}: {
  to: string;
  fen?: string;
  side: Side;
  goal: Goal;
  name: string;
  sub?: ReactNode;
  result?: EndgameResult;
}) {
  return (
    <Link
      to={to}
      className="flex items-center gap-3 rounded-xl border border-border bg-card p-2.5 text-foreground no-underline transition-colors hover:border-primary hover:bg-muted"
    >
      <span className="shrink-0 [&_.mini]:size-24">
        {fen ? <MiniBoard fen={fen} flip={side === 'black'} /> : <Skeleton className="size-24 rounded-lg" />}
      </span>
      <span className="grid min-w-0 gap-1">
        <b className="font-semibold">{name}</b>
        <span className="text-xs text-muted-foreground">
          {goal === 'win' ? 'Win' : 'Hold the draw'} as {side === 'white' ? 'White' : 'Black'}
        </span>
        {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
        {result?.done ? (
          <span className="flex items-center gap-1 text-xs font-medium text-ok">
            <Icon name="check" size="sm" />
            Done
          </span>
        ) : result ? (
          <span className="text-xs text-muted-foreground">
            Tried {result.tries === 1 ? 'once' : `${result.tries} times`}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

/** Endgames where the user let a win or a draw slip, from the reviews. */
function Mine() {
  const games = useGameFacts();
  const facts = useReviewFacts();
  const { results } = usePlayStore();
  const [all, setAll] = useState(false);
  const spoiled = useMemo(
    () => (games && facts ? spoiledEndgames(joinReviews(games, facts, loadPrefs().method)) : undefined),
    [games, facts],
  );
  /** after an update the reviews are gone through again in the background */
  const pending = useMemo(() => !!facts && [...facts.values()].some((f) => f.v !== REVIEW_FACTS_VERSION), [facts]);
  const shown = useMemo(() => spoiled?.slice(0, all ? undefined : FIRST), [spoiled, all]);
  const fens = useLiveQuery(async () => {
    if (!shown) return undefined;
    const rows = await db.games.bulkGet(shown.map((s) => s.game.id));
    return new Map(rows.map((g, i) => [shown[i].game.id, g && fenAfter(g.moves, shown[i].ply)]));
  }, [shown]);

  return (
    <Card>
      <CardHeader>
        <div>
          <h2>From your games</h2>
          <p>Reviewed endgames where you let a win or a draw slip</p>
        </div>
      </CardHeader>
      {!shown ? (
        <div className={GRID}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-29 rounded-xl" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {pending ? (
            'Looking through your reviews. This can take a minute after an update.'
          ) : (
            <>
              None so far. They come from <Link to="/games">reviewed games</Link>.
            </>
          )}
        </p>
      ) : (
        <>
          <div className={GRID}>
            {shown.map((s) => (
              <Tile
                key={spoiledId(s.game.id, s.ply)}
                to={playGameHref(s.game.id, s.ply, s.goal)}
                fen={fens?.get(s.game.id)}
                side={s.game.myColor!}
                goal={s.goal}
                name={s.game.opponent ?? 'Unknown'}
                sub={
                  <>
                    {s.game.myResult === 'draw' ? 'Drawn' : 'Lost'}, {dayLabel(s.game)}
                  </>
                }
                result={results[spoiledId(s.game.id, s.ply)]}
              />
            ))}
          </div>
          {!all && spoiled!.length > FIRST && (
            <ShowAll total={spoiled!.length} onClick={() => setAll(true)} className="mt-3" />
          )}
        </>
      )}
    </Card>
  );
}

/** `/endgames`: positions to win or hold against the engine, the basic ones and the user's own. */
export default function EndgamesPage() {
  const { results } = usePlayStore();
  const done = ENDGAMES.filter((e) => results[e.id]?.done).length;
  return (
    <>
      <PageHeader
        title="Endgames"
        end={
          <span className="text-xs text-muted-foreground">
            {done} of {count_(ENDGAMES.length, 'basic endgame')} done
          </span>
        }
      />
      <Mine />
      {ENDGAME_GROUPS.map((group) => (
        <Card key={group}>
          <CardHeader>
            <h2>{group}</h2>
          </CardHeader>
          <div className={GRID}>
            {ENDGAMES.filter((e) => e.group === group).map((e) => (
              <Tile
                key={e.id}
                to={playDrillHref(e.id)}
                fen={e.fen}
                side={e.side}
                goal={e.goal}
                name={e.name}
                result={results[e.id]}
              />
            ))}
          </div>
        </Card>
      ))}
    </>
  );
}
