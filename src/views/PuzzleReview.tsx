import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, PageHeader } from '@/components/page-header';
import { Tile } from '@/components/ui/tile';
import { dueLabel } from '../openings/drill';
import { useNow } from '../openings/useDue';
import { OLD_AT_ONCE, OLD_PER_DAY } from '../puzzles/cards';
import { dueNow, puzzleGone, startOldMisses, useCardCounts, useOldMisses } from '../puzzles/store';
import type { PuzzleCard } from '../puzzles/types';
import { PUZZLE_HEADER, PuzzleNav } from '../puzzles/ui/common';
import { PuzzleLoading } from '../puzzles/ui/Loading';
import Trainer from '../puzzles/ui/Trainer';
import { count_ } from '../ui/format';
import Icon from '../ui/Icon';

/** Puzzles in one session; the rest stays due. */
const SESSION = 50;

/** /puzzles/review: missed puzzles on spaced repetition; `?go=1` plays the ones that are due. */
export default function PuzzleReview() {
  const [search] = useSearchParams();
  const go = search.get('go') === '1';
  return (
    <>
      <PageHeader title="Puzzles" className={PUZZLE_HEADER}>
        <PuzzleNav />
      </PageHeader>
      {go ? (
        <>
          <p className="text-sm text-muted-foreground">
            <b className="font-semibold text-foreground">Puzzle review</b> · Does not change your rating
          </p>
          <Session />
        </>
      ) : (
        <Overview />
      )}
    </>
  );
}

function Session() {
  /** fixed when the session starts: a puzzle missed in it comes back in the next one */
  const [cards, setCards] = useState<PuzzleCard[]>();
  useEffect(() => {
    let live = true;
    void dueNow(SESSION).then((c) => live && setCards(c));
    return () => {
      live = false;
    };
  }, []);
  const queue = useMemo(
    () =>
      cards && {
        items: cards,
        back: { to: '/puzzles/review', label: 'Finish' },
        onGone: (id: string) => void puzzleGone(id),
      },
    [cards],
  );
  if (!queue) return <PuzzleLoading label="Loading your puzzles…" />;
  if (!queue.items.length) return <Navigate to="/puzzles/review" replace />;
  return <Trainer angle="mix" fixedMode="review" queue={queue} titled />;
}

function Overview() {
  const cards = useCardCounts();
  const old = useOldMisses();
  const now = useNow();
  const [adding, setAdding] = useState(false);
  if (!cards) return null;
  const { due, active, known, next } = cards;
  // reading a long history takes seconds: what is due doesn't wait for it
  if (old === undefined && !active && !known) return null;
  const add = async () => {
    setAdding(true);
    await startOldMisses().finally(() => setAdding(false));
  };
  const line = [active && `${active.toLocaleString()} on repeat`, known && `${known.toLocaleString()} known`]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      {active || known ? (
        <Card className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
          <Tile size="lg" tone={due ? 'soft' : 'ok'}>
            <Icon name={due ? 'retry' : 'check'} />
          </Tile>
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="text-base">{due ? `${count_(due, 'puzzle')} due for review` : 'Nothing due now'}</h2>
            <p className="text-sm text-muted-foreground">
              {line}
              {!due && next && `. The next one comes ${dueLabel(next, now)}.`}
            </p>
          </div>
          {due > 0 ? (
            <Button asChild>
              <Link to="/puzzles/review?go=1">Start</Link>
            </Button>
          ) : (
            <Button asChild variant="outline">
              <Link to="/puzzles/train">Solve new puzzles</Link>
            </Button>
          )}
        </Card>
      ) : (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="No puzzles to review yet"
            className="max-sm:p-4"
            actions={
              <Button asChild variant={old ? 'outline' : 'default'}>
                <Link to="/puzzles/train">Solve puzzles</Link>
              </Button>
            }
          >
            A puzzle you miss or solve with a hint comes back here the next day, then after longer and longer breaks,
            until you know it.
          </EmptyState>
        </Card>
      )}
      {!!old && (
        <Card className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5">
          <Tile size="lg">
            <Icon name="clock" />
          </Tile>
          <div className="min-w-0 flex-1 basis-48">
            <h2 className="text-base">{count_(old, 'missed puzzle')} not on repeat</h2>
            <p className="text-sm text-muted-foreground">
              {old > OLD_AT_ONCE ? `Adds the newest ${OLD_AT_ONCE}, up to` : 'Up to'} {OLD_PER_DAY} a day, from
              tomorrow.
            </p>
          </div>
          <Button variant="outline" onClick={() => void add()} disabled={adding}>
            Put on repeat
          </Button>
        </Card>
      )}
    </>
  );
}
