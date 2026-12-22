import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, type OpeningDrill } from '../db/schema';
import { useFlash } from '../puzzles/ui/hooks';
import { ARROW } from '../review/arrows';
import Board from '../review/Board';
import { useUiPrefs } from '../review/uiPrefs';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import { TREE_BOARD_CARD, TREE_GRID, TREE_HEADER, TREE_PANEL_CARD, TREE_TITLE } from '../review/ui/treeLayout';
import Icon from '../ui/Icon';
import { formatSans, type CourseInfo } from './courses';
import {
  drillId,
  dueLabel,
  practiceDone,
  practiceFen,
  reply,
  schedule,
  showMove,
  startPractice,
  tryMove,
  userMoves,
  userTurn,
  type Practice as State,
} from './drill';
import { drillHref } from './useCourses';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card } from '@/components/ui/card';

const RED = '#c4493b';
/** how long the app waits before playing its move */
const REPLY_MS = 450;

/**
 * Practice one book line: the user plays one side from the start, the app answers with the line. A wrong move is
 * taken back; a finished run schedules the line's next review (`drill.ts`).
 */
export default function Practice({
  course,
  sans,
  name,
  startSide,
  onExit,
}: {
  course: CourseInfo;
  sans: string[];
  name: string;
  /** the side to play first; it can be switched */
  startSide: 'white' | 'black';
  onExit: () => void;
}) {
  const [ui] = useUiPrefs();
  const play = useSounds(ui.sounds);
  const id = drillId(course.slug, sans);
  const card = useLiveQuery(() => db.openingDrills.get(id), [id]);
  const [side, setSide] = useState<'white' | 'black'>(startSide);
  const [p, setP] = useState(() => startPractice(sans, side));
  const [flash, showFlash] = useFlash();
  /** the card saved by the run that just ended */
  const [result, setResult] = useState<OpeningDrill>();
  const [now] = useState(() => new Date());
  const nextDue = useLiveQuery(
    () =>
      db.openingDrills
        .where('due')
        .belowOrEqual(new Date().toISOString())
        .filter((d) => d.id !== id)
        .first(),
    [id, result],
  );

  const finish = async (s: State) => {
    if (!practiceDone(s)) return;
    const prev = await db.openingDrills.get(id);
    const next = schedule(prev, { slug: course.slug, name, sans, side }, s.errors, new Date());
    await db.openingDrills.put(next);
    setResult(next);
  };

  const restart = (as = side) => {
    setSide(as);
    setP(startPractice(sans, as));
    setResult(undefined);
  };

  // the app plays the other side's moves
  const replied = useEffectEvent((n: State) => void finish(n));
  useEffect(() => {
    if (practiceDone(p) || userTurn(p)) return;
    const h = setTimeout(() => {
      const n = reply(p);
      setP(n);
      replied(n);
    }, REPLY_MS);
    return () => clearTimeout(h);
  }, [p]);

  // a sound for each move played
  const lastPly = useRef(0);
  useEffect(() => {
    if (p.ply > lastPly.current) play(soundForSan(p.moves[p.ply - 1].san));
    lastPly.current = p.ply;
  }, [p, play]);

  const onMove = (uci: string) => {
    const r = tryMove(p, uci);
    setP(r.p);
    if (r.right) void finish(r.p);
    else {
      showFlash(uci);
      play('wrong');
    }
  };

  const done = practiceDone(p);
  const want = !done ? p.moves[p.ply] : undefined;
  const yours = userMoves(p);
  const played = p.moves.slice(0, p.ply).filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === p.side).length;
  const marks: { square: string; color: string }[] = [];
  if (flash) marks.push({ square: flash.slice(0, 2), color: RED }, { square: flash.slice(2, 4), color: RED });
  // after two wrong tries, the piece to move
  if (want && userTurn(p) && p.misses >= 2 && !p.shown) marks.push({ square: want.uci.slice(0, 2), color: ARROW.only });
  const last = p.ply ? p.moves[p.ply - 1].uci : undefined;

  return (
    <div className={TREE_GRID}>
      <header className={TREE_HEADER}>
        <div className="flex w-full min-w-0 items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Back to the lines"
            title="Back to the lines"
            onClick={onExit}
          >
            <Icon name="back" />
          </Button>
          <h1 className={TREE_TITLE}>Practice: {course.family}</h1>
        </div>
        <ButtonGroup aria-label="Your side">
          {(['white', 'black'] as const).map((s) => (
            <ButtonGroupItem key={s} active={side === s} onClick={() => restart(s)}>
              {s === 'white' ? 'White' : 'Black'}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={name}>
          {name}
        </p>
      </header>

      <Card className={TREE_BOARD_CARD}>
        <Board
          fen={practiceFen(p)}
          orientation={side}
          lastMove={last ? { from: last.slice(0, 2), to: last.slice(2, 4) } : undefined}
          arrows={want && p.shown ? [{ from: want.uci.slice(0, 2), to: want.uci.slice(2, 4), color: ARROW.best }] : []}
          marks={marks}
          movable={p.side}
          onMove={userTurn(p) ? onMove : undefined}
        />
      </Card>

      <Card className={`${TREE_PANEL_CARD} gap-4 p-4`}>
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
            <strong>
              Move {Math.min(played + (done ? 0 : 1), yours)} of {yours}
            </strong>
            <span className="text-muted-foreground">
              {p.errors} {p.errors === 1 ? 'mistake' : 'mistakes'}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${yours ? (played / yours) * 100 : 0}%` }}
            />
          </div>
        </div>

        {done ? (
          <div className="grid gap-3 rounded-lg bg-muted p-4 text-sm">
            <strong className="text-base">
              {p.errors === 0
                ? 'Played without a mistake'
                : `Line complete, ${p.errors} ${p.errors === 1 ? 'mistake' : 'mistakes'}`}
            </strong>
            {result && (
              <p className="text-muted-foreground">
                {p.errors >= 2 ? 'It comes back soon for another try' : 'Next review'}:{' '}
                {dueLabel(result, new Date(result.lastAt))}.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => restart()}>
                <Icon name="retry" />
                Practice again
              </Button>
              {nextDue && (
                <Button asChild variant="outline">
                  <Link to={drillHref(nextDue)}>Next due line</Link>
                </Button>
              )}
              <Button variant="outline" onClick={onExit}>
                Back to the lines
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 text-sm">
            <p className="min-h-10">
              {!userTurn(p) ? (
                <span className="text-muted-foreground">{side === 'white' ? 'Black' : 'White'} is moving…</span>
              ) : p.shown && want ? (
                <>
                  Play <strong>{formatSans([want.san], p.ply)}</strong>, the move of this line.
                </>
              ) : p.misses ? (
                <span className="text-destructive">
                  That isn&apos;t this line&apos;s move. Try again{p.misses >= 2 ? ': the highlighted piece moves' : ''}
                  .
                </span>
              ) : p.ply === 0 || p.ply === 1 ? (
                <>Play the line&apos;s first move for {side === 'white' ? 'White' : 'Black'}.</>
              ) : (
                <>Your move.</>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={!userTurn(p) || p.shown} onClick={() => setP(showMove)}>
                <Icon name="eye" />
                Show move
              </Button>
              <Button variant="outline" onClick={() => restart()}>
                <Icon name="retry" />
                Restart
              </Button>
            </div>
          </div>
        )}

        <div className="mt-auto border-t border-border pt-3 text-xs text-muted-foreground">
          {card ? (
            <>
              Practised {card.reps ? `${card.reps} ${card.reps === 1 ? 'time' : 'times'} in a row cleanly` : 'before'} ·
              next review {dueLabel(card, now)}
            </>
          ) : (
            'First time with this line. Finishing it schedules a review, sooner when there were mistakes.'
          )}
        </div>
      </Card>
    </div>
  );
}
