import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { loadPrefs } from '../engine/prefs';
import { dayLabel } from '../import/dates';
import { requestSpot } from '../puzzles/client';
import { usePuzzlePrefs } from '../puzzles/prefs';
import { loadTally, saveTally, withSpot, type Spot } from '../puzzles/spot';
import { repeatPuzzle } from '../puzzles/store';
import { PuzzleHead } from '../puzzles/ui/common';
import { PUZZLE_BOARD, PUZZLE_GRID_TITLED, PUZZLE_PANEL } from '../puzzles/ui/layout';
import { LoadFailed, PuzzleLoading } from '../puzzles/ui/Loading';
import { OnRepeat } from '../puzzles/ui/Trainer';
import { ARROW, MARK } from '../review/arrows';
import Board, { type BoardArrow } from '../review/Board';
import { keyIsTaken } from '../review/keys';
import { moveLabel } from '../review/lines';
import StepControls from '../review/ui/StepControls';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import Icon from '../ui/Icon';

const AUTOPLAY_MS = 1000;

/** /puzzles/spot: a few moves of one of your games, with one blunder among them. */
export default function PuzzleSpot() {
  /** null: there is no reviewed game with a blunder */
  const [spot, setSpot] = useState<Spot | null>();
  /** counts the questions: with few blunders the same one can come twice in a row */
  const [round, setRound] = useState(0);
  const [failed, setFailed] = useState<unknown>();
  const [tally, setTally] = useState(loadTally);
  const asked = useRef(0);

  const next = useCallback(async () => {
    const n = ++asked.current;
    setFailed(undefined);
    try {
      const { method } = loadPrefs();
      const { seen } = loadTally();
      let s = await requestSpot(method, seen);
      if (!s && seen.length) {
        // all of them were asked: start again, if possible not with the last one
        const last = seen.slice(-1);
        s = (await requestSpot(method, last)) ?? (await requestSpot(method, []));
        if (n === asked.current) saveTally({ ...loadTally(), seen: last });
      }
      if (n !== asked.current) return;
      setSpot(s ?? null);
      setRound(n);
    } catch (e) {
      if (n === asked.current) setFailed(e ?? true);
    }
  }, []);
  useEffect(() => {
    void next();
  }, [next]);

  const answer = (right: boolean) => {
    const t = withSpot(loadTally(), spot!.id, right);
    saveTally(t);
    setTally(t);
  };
  return (
    <>
      <PuzzleHead
        title="Find the blunder"
        sub={tally.total ? `${tally.right} of ${tally.total} found` : 'One of these moves is a blunder'}
      />
      {failed ? (
        <LoadFailed error={failed} onRetry={() => void next()} />
      ) : spot === null ? (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="No blunders to find yet"
            className="max-sm:p-4"
            actions={
              <Button asChild>
                <Link to="/games">Go to games</Link>
              </Button>
            }
          >
            Review some games first. The blunders in them, yours and your opponents&apos;, are asked here.
          </EmptyState>
        </Card>
      ) : spot ? (
        <Question key={round} spot={spot} onAnswer={answer} onNext={() => void next()} />
      ) : (
        <PuzzleLoading label="Looking through your games…" slowLabel="Still going through your games…" />
      )}
    </>
  );
}

function Question({ spot, onAnswer, onNext }: { spot: Spot; onAnswer: (right: boolean) => void; onNext: () => void }) {
  const { moves, at: blunder } = spot;
  /** half-moves played on the board */
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [prefs] = usePuzzlePrefs();
  const sound = useSounds(prefs.sounds);
  const over = pick !== undefined;
  const right = pick === blunder;

  const go = (to: number) => {
    const n = Math.max(0, Math.min(moves.length, to));
    if (n === i) return;
    if (n > 0) sound(soundForSan(moves[n - 1].san));
    setI(n);
  };
  const step = (to: number) => {
    setPlaying(false);
    go(to);
  };
  const tick = useEffectEvent(() => {
    if (i < moves.length) go(i + 1);
    else setPlaying(false);
  });
  useEffect(() => {
    if (!playing) return;
    const h = window.setInterval(() => tick(), AUTOPLAY_MS);
    return () => window.clearInterval(h);
  }, [playing]);

  const choose = () => {
    if (over || !i) return;
    const ok = i - 1 === blunder;
    setPlaying(false);
    setPick(i - 1);
    setI(blunder);
    sound(ok ? 'correct' : 'wrong');
    onAnswer(ok);
    // your own blunder that you didn't see: it comes back as a puzzle
    if (!ok && spot.mine) void repeatPuzzle(`g-${spot.id}`, spot.rating);
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || keyIsTaken(e)) return;
    const act = {
      ArrowLeft: () => step(i - 1),
      ArrowRight: () => step(i + 1),
      Home: () => step(0),
      End: () => step(moves.length),
      f: () => setFlipped((v) => !v),
      n: over && !e.repeat ? onNext : undefined,
      Enter: !over || e.repeat || (e.target as HTMLElement).closest?.('button, a') ? undefined : onNext,
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!act) return;
    e.preventDefault();
    act();
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const last = i ? moves[i - 1] : undefined;
  const bad = moves[blunder];
  const side = bad.color === 'w' ? 'White' : 'Black';
  const label = (k: number) => `${moveLabel(moves[k], true)}${moves[k].san}`;
  const arrows: BoardArrow[] =
    over && i === blunder
      ? [
          { from: bad.uci.slice(0, 2), to: bad.uci.slice(2, 4), color: MARK.wrong },
          { from: spot.best.uci.slice(0, 2), to: spot.best.uci.slice(2, 4), color: ARROW.best },
        ]
      : [];
  return (
    <div className={PUZZLE_GRID_TITLED}>
      <Card className={PUZZLE_BOARD}>
        <Board
          fen={last?.fen ?? spot.fen}
          lastMove={last && { from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) }}
          orientation={(spot.myColor === 'white') !== flipped ? 'white' : 'black'}
          arrows={arrows}
        />
        <div className="mt-2 flex justify-center">
          <StepControls
            atStart={!i}
            atEnd={i >= moves.length}
            onFirst={() => step(0)}
            onPrev={() => step(i - 1)}
            onNext={() => step(i + 1)}
            onLast={() => step(moves.length)}
            autoplay={playing}
            onAutoplay={() => {
              if (!playing && i >= moves.length) go(0);
              setPlaying(!playing);
            }}
            onFlip={() => setFlipped((v) => !v)}
          />
        </div>
      </Card>
      <div className={PUZZLE_PANEL}>
        <Card className={cn(over && (right ? 'border-ok' : 'border-destructive/60'))}>
          <div className="flex items-center gap-3" role="status">
            <Tile tone={!over ? 'soft' : right ? 'ok' : 'danger'}>
              <Icon name={!over ? 'search' : right ? 'check' : 'x'} />
            </Tile>
            <div>
              <b className="block font-semibold">
                {!over ? 'Which move is the blunder?' : right ? 'Found' : `It was ${label(blunder)}`}
              </b>
              <small className="block text-xs text-muted-foreground">
                {!over
                  ? 'Step through the moves, then pick one.'
                  : `${spot.mine ? 'Your' : `${side}'s`} winning chances fell from ${spot.best.win}% to ${spot.win}%. ${spot.best.san} was best.`}
              </small>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1 border-t border-border pt-3">
            {moves.map((m, k) => (
              <button
                key={k}
                className={cn(
                  'inline min-h-8 cursor-pointer rounded-md border border-transparent bg-transparent px-2 py-0.5 font-medium hover:border-primary hover:bg-card',
                  i === k + 1 && 'border-primary bg-accent',
                  over && k === blunder && 'text-destructive',
                )}
                aria-current={i === k + 1}
                onClick={() => step(k + 1)}
              >
                {moveLabel(m, k === 0)}
                {m.san}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            {over ? (
              <>
                <Button onClick={onNext} title="Next (N or Enter)">
                  Next
                  <Icon name="next" />
                </Button>
                <Button asChild variant="outline">
                  <Link to={`/game/${spot.gameId}/review?ply=${spot.ply}`}>Open in the review</Link>
                </Button>
              </>
            ) : (
              <Button onClick={choose} disabled={!i}>
                {i ? `${label(i - 1)} is the blunder` : 'Pick a move'}
              </Button>
            )}
          </div>
          {over && !right && spot.mine && <OnRepeat id={`g-${spot.id}`} />}
        </Card>
        {over && (
          <p className="px-1 text-sm text-muted-foreground">
            From your game{spot.from.opponent && ` vs ${spot.from.opponent}`}, {dayLabel(spot.from)}
          </p>
        )}
      </div>
    </div>
  );
}
