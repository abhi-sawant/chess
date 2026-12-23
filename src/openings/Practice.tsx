import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { db, type OpeningDrill } from '../db/schema';
import { useFlash } from '../puzzles/ui/hooks';
import { ARROW, MARK } from '../review/arrows';
import Board from '../review/Board';
import { useUiPrefs } from '../review/uiPrefs';
import TypedMove from '../review/ui/TypedMove';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import ShortMenu from '../review/ui/ShortMenu';
import {
  TREE_BOARD,
  TREE_BOARD_CARD,
  TREE_GRID,
  TREE_HEADER,
  TREE_HEADLINE,
  TREE_PANEL_CARD,
  TREE_TITLE,
} from '../review/ui/treeLayout';
import Icon from '../ui/Icon';
import { formatSans, openingData, type CourseInfo } from './courses';
import {
  carriedMisses,
  dueLabel,
  errorsOf,
  practiceDone,
  practiceFen,
  reply,
  schedule,
  showMove,
  sideMoves,
  startPractice,
  tryMove,
  userMoves,
  userTurn,
  type Practice as State,
} from './drill';
import { drillId } from './drillCard';
import { lineMistakes } from './pitfalls';
import { drillHref } from './useCourses';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card } from '@/components/ui/card';

/** how long the app waits before playing its move */
const REPLY_MS = 450;

type Side = 'white' | 'black';
const SIDE = { white: 'White', black: 'Black' } as const;

/**
 * Practice one book line: the user plays one side from the start, the app answers with the line. A wrong move is
 * taken back; a finished run schedules the line's next review (`drill.ts`). A side that is new to the user goes through
 * the line once with the moves shown, then from memory.
 */
export default function Practice({
  course,
  sans,
  name,
  startSide,
  practised,
  book,
  onExit,
  repertoire,
}: {
  course: CourseInfo;
  sans: string[];
  name: string;
  /** the side to play first; it can be switched */
  startSide: Side;
  /** the sides this line was practised from before */
  practised: readonly Side[];
  /** the sound book moves before each move of the line (UCI) */
  book: readonly ReadonlySet<string>[];
  onExit: () => void;
  /** a line of the repertoire is practised: where the next one is, if any is due or new. `onExit` leads back there */
  repertoire?: { next?: string };
}) {
  const [ui] = useUiPrefs();
  const play = useSounds(ui.sounds);
  /** a line of one move is played by White alone */
  const canPlay = (s: Side) => sideMoves(sans, s) > 0;
  const [side, setSide] = useState<Side>(() => (canPlay(startSide) ? startSide : 'white'));
  /** sides that need no first look: practised before, or walked through on this page */
  const [seen, setSeen] = useState(practised);
  const [p, setP] = useState(() => startPractice(sans, side, { guided: !practised.includes(side) }));
  /** what the side not on the board got wrong in its unfinished run */
  const [aside, setAside] = useState<readonly number[]>([]);
  const id = drillId(course.slug, sans, side);
  const card = useLiveQuery(() => db.openingDrills.get(id), [id]);
  const errors = errorsOf(p);
  const mistakes = useMemo(
    () => lineMistakes(openingData(), sans).filter((x) => (x.ply % 2 === 0) === (side === 'white')),
    [sans, side],
  );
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
    if (!practiceDone(s) || !userMoves(s)) return;
    setSeen((list) => [...list, side]);
    if (s.guided) return;
    const prev = await db.openingDrills.get(id);
    const next = schedule(prev, { slug: course.slug, name, sans, side }, errorsOf(s), new Date());
    await db.openingDrills.put(next);
    setResult(next);
  };

  const restart = (guided = !seen.includes(side)) => {
    // an unfinished run keeps its mistakes, however often it is started again
    setP(startPractice(sans, side, { guided, missed: carriedMisses(p) }));
    setResult(undefined);
  };
  const playAs = (as: Side) => {
    if (as === side) return restart();
    setSide(as);
    setAside(carriedMisses(p));
    setP(startPractice(sans, as, { guided: !seen.includes(as), missed: aside }));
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
    const r = tryMove(p, uci, book[p.ply]);
    setP(r.p);
    if (r.right) void finish(r.p);
    else if (!r.p.other) {
      showFlash(uci);
      play('wrong');
    }
  };

  const done = practiceDone(p);
  const want = !done ? p.moves[p.ply] : undefined;
  const yours = userMoves(p);
  const played = p.moves.slice(0, p.ply).filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === p.side).length;
  const marks: { square: string; color: string }[] = [];
  if (flash)
    marks.push({ square: flash.slice(0, 2), color: MARK.wrong }, { square: flash.slice(2, 4), color: MARK.wrong });
  // after two wrong tries, the piece to move
  if (want && userTurn(p) && p.misses >= 2 && !p.shown) marks.push({ square: want.uci.slice(0, 2), color: ARROW.only });
  const last = p.ply ? p.moves[p.ply - 1].uci : undefined;

  return (
    <div className={TREE_GRID}>
      <header className={TREE_HEADER}>
        <div className={TREE_HEADLINE}>
          <ShortMenu />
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
            <ButtonGroupItem
              key={s}
              active={side === s}
              disabled={!canPlay(s)}
              title={canPlay(s) ? undefined : `${SIDE[s]} has no moves in this line`}
              onClick={() => playAs(s)}
            >
              {SIDE[s]}
            </ButtonGroupItem>
          ))}
        </ButtonGroup>
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={name}>
          {name}
        </p>
      </header>

      <Card className={TREE_BOARD_CARD}>
        <div className={TREE_BOARD}>
          <Board
            fen={practiceFen(p)}
            orientation={side}
            lastMove={last ? { from: last.slice(0, 2), to: last.slice(2, 4) } : undefined}
            arrows={
              want && p.shown ? [{ from: want.uci.slice(0, 2), to: want.uci.slice(2, 4), color: ARROW.best }] : []
            }
            marks={marks}
            movable={p.side}
            onMove={userTurn(p) ? onMove : undefined}
          />
          <TypedMove
            fen={practiceFen(p)}
            lastMove={last ? { from: last.slice(0, 2), to: last.slice(2, 4) } : undefined}
            san={p.ply ? p.moves[p.ply - 1].san : undefined}
            movable={p.side}
            onMove={userTurn(p) ? onMove : undefined}
          />
        </div>
      </Card>

      <Card className={`${TREE_PANEL_CARD} gap-4 p-4`}>
        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
            <strong>
              Move {Math.min(played + (done ? 0 : 1), yours)} of {yours}
            </strong>
            <span className="text-muted-foreground">
              {p.guided ? 'First look, moves shown' : `${errors} ${errors === 1 ? 'mistake' : 'mistakes'}`}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-[width]"
              style={{ width: `${yours ? (played / yours) * 100 : 0}%` }}
            />
          </div>
        </div>

        {mistakes.length > 0 && !done && (
          <p className="rounded-lg bg-muted px-3 py-2 text-sm">
            <span className="mr-1.5 inline-block align-text-bottom text-warn">
              <Icon name="warn" size="sm" />
            </span>
            {SIDE[side]} goes wrong in this line:{' '}
            {mistakes.map((x) => `${formatSans([x.p.san], x.ply)} is a ${x.p.cls}, ${x.p.best} is better`).join('; ')}.
            Practise it as {SIDE[side === 'white' ? 'black' : 'white']} to learn the punishment.
          </p>
        )}

        {done && p.guided ? (
          <div className="grid gap-3 rounded-lg bg-muted p-4 text-sm">
            <strong className="text-base">That was the line</strong>
            <p className="text-muted-foreground">Now play it from memory. Only that run counts.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => restart(false)}>
                <Icon name="target" />
                Play from memory
              </Button>
              <Button variant="outline" onClick={() => restart(true)}>
                Show it again
              </Button>
            </div>
          </div>
        ) : done ? (
          <div className="grid gap-3 rounded-lg bg-muted p-4 text-sm">
            <strong className="text-base">
              {errors === 0
                ? 'Played without a mistake'
                : `Line complete, ${errors} ${errors === 1 ? 'mistake' : 'mistakes'}`}
            </strong>
            {result && (
              <p className="text-muted-foreground">
                {!result.interval ? 'It comes back soon for another try' : 'Next review'}:{' '}
                {dueLabel(result, new Date(result.lastAt))}.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => restart()}>
                <Icon name="retry" />
                Practice again
              </Button>
              {(repertoire ? repertoire.next : nextDue) && (
                <Button asChild variant="outline">
                  <Link to={repertoire?.next ?? drillHref(nextDue!)}>{repertoire ? 'Next line' : 'Next due line'}</Link>
                </Button>
              )}
              <Button variant="outline" onClick={onExit}>
                {repertoire ? 'Back to my repertoire' : 'Back to the lines'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 text-sm">
            <p className="min-h-10" role="status">
              {!userTurn(p) ? (
                <span className="text-muted-foreground">{SIDE[side === 'white' ? 'black' : 'white']} is moving…</span>
              ) : p.other && want ? (
                <>
                  Also a book move. This line plays <strong>{formatSans([want.san], p.ply)}</strong>.
                </>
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
                <>Play the line&apos;s first move for {SIDE[side]}.</>
              ) : (
                <>Your move.</>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {p.guided ? (
                <Button variant="outline" onClick={() => restart(false)}>
                  <Icon name="target" />
                  Skip to playing from memory
                </Button>
              ) : (
                <Button variant="outline" disabled={!userTurn(p) || p.shown} onClick={() => setP(showMove)}>
                  <Icon name="eye" />
                  Show move
                </Button>
              )}
              <Button
                variant="outline"
                title={errors ? 'Start again from move 1; the mistakes made so far still count' : undefined}
                onClick={() => restart(p.guided)}
              >
                <Icon name="retry" />
                Restart
              </Button>
            </div>
          </div>
        )}

        <div className="mt-auto border-t border-border pt-3 text-xs text-muted-foreground">
          {card ? (
            <>
              Practised as {SIDE[side]}{' '}
              {card.reps ? `${card.reps} ${card.reps === 1 ? 'time' : 'times'} in a row cleanly` : 'before'} · next
              review {dueLabel(card, now)}
            </>
          ) : (
            `First time with this line as ${SIDE[side]}. Finishing it from memory schedules a review, sooner when there were mistakes.`
          )}
        </div>
      </Card>
    </div>
  );
}
