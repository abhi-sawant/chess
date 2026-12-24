import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { ARROW } from '../review/arrows';
import Board from '../review/Board';
import { keyIsTaken } from '../review/keys';
import { useUiPrefs } from '../review/uiPrefs';
import ShortMenu from '../review/ui/ShortMenu';
import StepControls from '../review/ui/StepControls';
import {
  SHORT_CONTROLS,
  TREE_BOARD,
  TREE_BOARD_CARD,
  TREE_GRID,
  TREE_HEADER,
  TREE_HEADLINE,
  TREE_PANEL_CARD,
  TREE_TITLE,
} from '../review/ui/treeLayout';
import TypedMove from '../review/ui/TypedMove';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import Icon from '../ui/Icon';
import { numbered, playMove, SIDE_NAME, startPlay, turnOf, type Goal, type Side } from './play';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface Props {
  title: string;
  fen: string;
  side: Side;
  goal: Goal;
  plan: string;
  /** the whole line in UCI moves, separated by spaces */
  solution: string;
  onClose: () => void;
}

/** A basic endgame played out from its start, to step through. The game being played waits behind it. */
export default function SolutionView({ title, fen: start, side, goal, plan, solution, onClose }: Props) {
  const [ui] = useUiPrefs();
  const play = useSounds(ui.sounds);
  const line = useMemo(() => {
    let state = startPlay(start, side, goal);
    for (const uci of solution.split(' ')) {
      const next = playMove(state, uci);
      if (!next) break;
      state = next;
    }
    return state;
  }, [start, side, goal, solution]);
  const { moves } = line;
  const [ply, setPly] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const atEnd = ply >= moves.length;
  const autoplay = playing && !atEnd;

  /** shows the position after `to` moves; a single step forward is heard */
  const show = (to: number) => {
    const at = Math.max(0, Math.min(moves.length, to));
    if (at === ply + 1) play(soundForSan(moves[ply].san));
    setPly(at);
  };
  const step = (to: number) => {
    setPlaying(false);
    show(to);
  };
  const toggleAutoplay = () => {
    if (!autoplay && atEnd) setPly(0);
    setPlaying(!autoplay);
  };

  const tick = useEffectEvent(() => show(ply + 1));
  useEffect(() => {
    if (!autoplay) return;
    const t = setTimeout(tick, ui.autoplayMs);
    return () => clearTimeout(t);
  }, [autoplay, ply, ui.autoplayMs]);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (keyIsTaken(e)) return;
    const act = {
      ArrowLeft: () => step(ply - 1),
      ArrowRight: () => step(ply + 1),
      Home: () => step(0),
      End: () => step(moves.length),
      a: toggleAutoplay,
      f: () => setFlipped((v) => !v),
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

  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // the list only, never the page
    const box = list.current;
    const at = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box) return;
    if (!at) box.scrollTop = 0;
    else if (at.offsetTop < box.scrollTop) box.scrollTop = at.offsetTop;
    else if (at.offsetTop + at.offsetHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = at.offsetTop + at.offsetHeight - box.clientHeight;
  }, [ply]);

  const last = ply ? moves[ply - 1] : undefined;
  const next = moves[ply];
  const position = last?.fen ?? start;
  const lastMove = last && { from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) };
  const blackStarts = turnOf(start) === 'black' ? 1 : 0;
  const orientation = (side === 'white') !== flipped ? 'white' : 'black';

  const cell = (i: number, san?: string) =>
    san === undefined ? (
      <span className="px-1.5">{i < 0 ? '…' : ''}</span>
    ) : (
      <button
        type="button"
        aria-current={ply === i + 1 || undefined}
        onClick={() => step(i + 1)}
        className={cn(
          'cursor-pointer justify-self-start rounded border-0 bg-transparent px-1.5 py-0.5 text-foreground shadow-none hover:bg-muted',
          ply === i + 1 && 'bg-primary text-primary-foreground hover:bg-primary',
        )}
      >
        {san}
      </button>
    );

  return (
    <div className={TREE_GRID}>
      <header className={TREE_HEADER}>
        <div className={TREE_HEADLINE}>
          <ShortMenu />
          <Button
            variant="outline"
            size="icon"
            aria-label="Back to your game"
            title="Back to your game"
            onClick={onClose}
          >
            <Icon name="back" />
          </Button>
          <h1 className={TREE_TITLE} title={title}>
            {title}
          </h1>
        </div>
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {goal === 'win' ? `How to win as ${SIDE_NAME[side]}` : `How to hold the draw as ${SIDE_NAME[side]}`}
        </p>
      </header>

      <Card className={TREE_BOARD_CARD}>
        <div className="review-short:flex review-short:gap-1.5">
          <div className={TREE_BOARD}>
            <Board
              fen={position}
              orientation={orientation}
              lastMove={lastMove}
              arrows={next ? [{ from: next.uci.slice(0, 2), to: next.uci.slice(2, 4), color: ARROW.best }] : []}
            />
            <TypedMove fen={position} lastMove={lastMove} san={last?.san} />
          </div>
          <div className={cn('mt-2 flex justify-center', SHORT_CONTROLS)}>
            <StepControls
              atStart={ply === 0}
              atEnd={atEnd}
              onFirst={() => step(0)}
              onPrev={() => step(ply - 1)}
              onNext={() => step(ply + 1)}
              onLast={() => step(moves.length)}
              autoplay={autoplay}
              onAutoplay={toggleAutoplay}
              onFlip={() => setFlipped((v) => !v)}
            />
          </div>
        </div>
      </Card>

      <Card className={`${TREE_PANEL_CARD} gap-4 p-4`}>
        <div className="grid gap-3 text-sm">
          <p className="rounded-lg bg-muted px-3 py-2">{plan}</p>
          <p className="text-muted-foreground">
            The arrow shows the next move. This is one line: if the engine defends another way against you, the idea
            stays the same.
          </p>
          <div>
            <Button onClick={onClose}>
              <Icon name="swords" />
              Try it yourself
            </Button>
          </div>
        </div>
        <ol
          ref={list}
          aria-label="Solution"
          className="relative grid max-h-60 min-h-0 content-start gap-y-1 overflow-y-auto border-t border-border pt-3 text-sm tabular-nums review-wide:max-h-none review-wide:flex-1"
        >
          {numbered(line).map((r, row) => (
            <li key={r.no} className="grid grid-cols-[2.5rem_1fr_1fr] items-center">
              <span className="text-muted-foreground">{r.no}.</span>
              {cell(row * 2 - blackStarts, r.white)}
              {cell(row * 2 + 1 - blackStarts, r.black)}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
