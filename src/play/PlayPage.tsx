import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { DEFAULT_POSITION } from 'chess.js';
import { db } from '../db/schema';
import { analysisLineHref } from '../review/analysisLink';
import Board from '../review/Board';
import { gameTitle } from '../review/gameInfo';
import { useUiPrefs } from '../review/uiPrefs';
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
import TypedMove from '../review/ui/TypedMove';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import Icon from '../ui/Icon';
import { usePageTitle } from '../ui/pageTitle';
import { endgameById, nextEndgame } from './endgames';
import {
  canTakeBack,
  endOf,
  fenAfter,
  fenNow,
  goalMet,
  HOLD_MOVES,
  isLevel,
  levelLabel,
  LEVELS,
  numbered,
  other,
  playableFen,
  playDrillHref,
  playMove,
  SIDE_NAME,
  startPlay,
  takeBack,
  turnOf,
  type End,
  type Goal,
  type Level,
  type PlayState,
  type Side,
} from './play';
import SolutionView from './SolutionView';
import solutions from './solutions.json';
import { spoiledId } from './spoiled';
import { loadGame, saveGame, saveLevel, saveResult, usePlayStore } from './store';
import { useOpponent } from './useOpponent';
import { EmptyState } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

/** What is played: where from, by whom, and what for. */
interface Source {
  key: string;
  title: string;
  fen: string;
  side: Side;
  goal?: Goal;
  /** the id its result is kept under */
  result?: string;
  /** one of the basic endgames: the side is given, and the engine plays its best */
  drill?: { id: string; plan: string; solution?: string };
}

const asSide = (v: string | null): Side | undefined => (v === 'white' || v === 'black' ? v : undefined);
const asGoal = (v: string | null): Goal | undefined => (v === 'win' || v === 'draw' ? v : undefined);

/**
 * `/play`: a position played out against the engine. `?drill=` is one of the basic endgames, `?game=&ply=` a position of
 * a stored game, `?fen=` any other (addresses from `play.ts`).
 */
export default function PlayPage() {
  const [params] = useSearchParams();
  const gameId = params.get('game');
  const game = useLiveQuery(async () => (gameId ? ((await db.games.get(gameId)) ?? null) : null), [gameId], 'loading');
  const drill = params.get('drill');
  const loading = !!gameId && (game === 'loading' || (!!game && game.id !== gameId));

  const source = useMemo((): Source | undefined => {
    const goal = asGoal(params.get('goal'));
    if (drill) {
      const e = endgameById(drill);
      return (
        e && {
          key: `drill:${e.id}`,
          title: e.name,
          fen: e.fen,
          side: e.side,
          goal: e.goal,
          result: e.id,
          drill: { id: e.id, plan: e.plan, solution: (solutions as Record<string, string>)[e.id] },
        }
      );
    }
    if (gameId) {
      // while the address changes the query still gives the game before
      if (!game || game === 'loading' || game.id !== gameId) return undefined;
      const ply = Math.max(0, Math.trunc(Number(params.get('ply'))) || 0);
      const fen = playableFen(fenAfter(game.moves, ply) ?? '');
      return (fen && {
        key: `${spoiledId(gameId, ply)}:${goal ?? ''}`,
        title: gameTitle(game),
        fen,
        side: game.myColor ?? turnOf(fen),
        goal,
        result: goal && spoiledId(gameId, ply),
      }) as Source | undefined;
    }
    const fen = playableFen(params.get('fen') ?? DEFAULT_POSITION);
    if (!fen) return undefined;
    const side = asSide(params.get('side')) ?? turnOf(fen);
    return {
      key: `${fen}:${side}`,
      title: fen === DEFAULT_POSITION ? 'New game' : 'Play from a position',
      fen,
      side,
    };
  }, [params, drill, gameId, game]);
  usePageTitle(source?.title);

  if (loading)
    return (
      <div className="grid gap-4" role="status">
        <span className="sr-only">Loading…</span>
        <Skeleton className="h-10 w-full max-w-md" />
        <Skeleton className="h-[min(70dvh,560px)] w-full" />
      </div>
    );
  if (!source)
    return (
      <Card>
        <EmptyState
          title="This position can’t be played"
          actions={
            <Button asChild variant="outline">
              <Link to="/endgames">Endgames</Link>
            </Button>
          }
        >
          The game is over there, it was deleted, or the address is wrong.
        </EmptyState>
      </Card>
    );
  return <PlayBoard key={source.key} source={source} />;
}

function endText(end: End, side: Side): string {
  switch (end.kind) {
    case 'checkmate':
      return end.winner === side ? 'Checkmate, you won' : 'Checkmate, the engine won';
    case 'resigned':
      return 'You resigned';
    case 'stalemate':
      return 'Draw by stalemate';
    case 'material':
      return 'Draw: too few pieces left to mate';
    case 'repetition':
      return 'Draw: the same position three times';
    case 'fifty':
      return 'Draw: fifty moves without a capture or a pawn move';
    case 'held':
      return `Draw held for ${HOLD_MOVES} moves`;
  }
}

function PlayBoard({ source }: { source: Source }) {
  const { fen: start, goal, drill, result } = source;
  const { level: savedLevel, results } = usePlayStore();
  const [ui] = useUiPrefs();
  const play = useSounds(ui.sounds);
  const navigate = useNavigate();
  const location = useLocation();

  const [saved] = useState(() => loadGame(source.key, start));
  const [level, setLevel] = useState<Level>(saved?.level ?? (drill ? 0 : savedLevel));
  const [state, setState] = useState<PlayState>(() => saved?.state ?? startPlay(start, source.side, goal));
  const [started, setStarted] = useState(!!saved);
  const [giveUp, setGiveUp] = useState(false);
  const [showing, setShowing] = useState(false);
  const { side } = state;
  const end = useMemo(() => endOf(state), [state]);
  const fen = fenNow(state);
  const last = state.moves.at(-1);
  const myTurn = !end && turnOf(fen) === side;

  useEffect(() => {
    if (!started) return;
    saveGame(end ? null : { key: source.key, level, state });
  }, [started, end, source.key, level, state]);

  /** the state after a move or a resignation, and its result when that ended the game */
  const go = (next: PlayState) => {
    setState(next);
    const over = endOf(next);
    if (over && goal && result) saveResult(result, goalMet(goal, over, side), !next.takenBack);
  };
  const { error, retry } = useOpponent(started && !end && !myTurn && !showing, state, level, (from, uci, cp) => {
    const next = playMove(from, uci, cp);
    if (next) go(next);
  });
  const onMove = (uci: string) => {
    const next = playMove(state, uci);
    if (!next) return;
    setStarted(true);
    setGiveUp(false);
    go(next);
  };
  const restart = (as: Side = side) => {
    setState(startPlay(start, as, goal));
    setGiveUp(false);
    setStarted(true);
  };
  const setUp = () => {
    saveGame(null);
    setState(startPlay(start, side, goal));
    setStarted(false);
  };

  // a sound for each move played
  const count = useRef(state.moves.length);
  useEffect(() => {
    if (state.moves.length > count.current) play(soundForSan(state.moves[state.moves.length - 1].san));
    count.current = state.moves.length;
  }, [state, play]);

  const back = () => void (location.key === 'default' ? navigate('/endgames') : navigate(-1));
  const lastMove = last && { from: last.uci.slice(0, 2), to: last.uci.slice(2, 4) };
  const rows = numbered(state);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [rows.length, showing]);

  const met = end && goal && goalMet(goal, end, side);
  const next = drill && nextEndgame(drill.id, (id) => !!results[id]?.done);
  const goalLine = goal && (goal === 'win' ? `Win this as ${SIDE_NAME[side]}` : `Hold the draw as ${SIDE_NAME[side]}`);
  const move = started || turnOf(start) === side ? onMove : undefined;

  if (showing && drill?.solution && goal)
    return (
      <SolutionView
        title={source.title}
        fen={start}
        side={side}
        goal={goal}
        plan={drill.plan}
        solution={drill.solution}
        onClose={() => setShowing(false)}
      />
    );

  return (
    <div className={TREE_GRID}>
      <header className={TREE_HEADER}>
        <div className={TREE_HEADLINE}>
          <ShortMenu />
          <Button variant="outline" size="icon" aria-label="Back" title="Back" onClick={back}>
            <Icon name="back" />
          </Button>
          <h1 className={TREE_TITLE} title={source.title}>
            {source.title}
          </h1>
        </div>
        <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {goalLine ?? `You play ${SIDE_NAME[side]}`} · Stockfish, {levelLabel(level).toLowerCase()}
        </p>
      </header>

      <Card className={TREE_BOARD_CARD}>
        <div className={TREE_BOARD}>
          <Board
            fen={fen}
            orientation={side}
            lastMove={lastMove}
            movable={side === 'white' ? 'w' : 'b'}
            onMove={myTurn ? move : undefined}
          />
          <TypedMove
            fen={fen}
            lastMove={lastMove}
            san={last?.san}
            movable={side === 'white' ? 'w' : 'b'}
            onMove={myTurn ? move : undefined}
          />
        </div>
      </Card>

      <Card className={`${TREE_PANEL_CARD} gap-4 p-4`}>
        {!started ? (
          <div className="grid gap-4 text-sm">
            {goalLine && <strong className="text-base">{goalLine}</strong>}
            {!drill && (
              <>
                {!goal && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span id="play-side">You play</span>
                    <ButtonGroup aria-labelledby="play-side">
                      {(['white', 'black'] as const).map((s) => (
                        <ButtonGroupItem
                          key={s}
                          active={side === s}
                          onClick={() => setState(startPlay(start, s, goal))}
                        >
                          {SIDE_NAME[s]}
                        </ButtonGroupItem>
                      ))}
                    </ButtonGroup>
                  </div>
                )}
                <div className="grid gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span id="play-level">Engine strength</span>
                    <Select
                      value={String(level)}
                      onValueChange={(v) => {
                        const l = Number(v);
                        if (!isLevel(l)) return;
                        setLevel(l);
                        saveLevel(l);
                      }}
                    >
                      <SelectTrigger aria-labelledby="play-level">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {LEVELS.map((l) => (
                          <SelectItem key={l} value={String(l)}>
                            {levelLabel(l)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Stockfish&apos;s own rating scale, not your site&apos;s.
                  </p>
                </div>
              </>
            )}
            {drill && <p className="text-muted-foreground">The engine defends as well as it can.</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setStarted(true)}>
                <Icon name="swords" />
                Start
              </Button>
              {myTurn && <span className="text-xs text-muted-foreground">or make a move on the board</span>}
            </div>
          </div>
        ) : end ? (
          <div className="grid gap-3 rounded-lg bg-muted p-4 text-sm">
            <div role="status">
              <strong className="text-base">{endText(end, side)}</strong>
              {goal && (
                <p className={met ? 'text-ok' : 'text-muted-foreground'}>
                  {!met
                    ? goal === 'win'
                      ? 'The position was winning.'
                      : 'The position was level.'
                    : state.takenBack
                      ? `Goal reached, with ${state.takenBack} ${state.takenBack === 1 ? 'move' : 'moves'} taken back. It counts as done without.`
                      : 'Goal reached.'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {met && next && !state.takenBack ? (
                <Button asChild>
                  <Link to={playDrillHref(next.id)} replace>
                    Next: {next.name}
                  </Link>
                </Button>
              ) : null}
              <Button variant={met && next && !state.takenBack ? 'outline' : 'default'} onClick={() => restart()}>
                <Icon name="retry" />
                Play again
              </Button>
              {canTakeBack(state) && !met && end.winner !== side && (
                <Button variant="outline" onClick={() => go(takeBack(state))}>
                  Take back
                </Button>
              )}
              {state.moves.length > 0 && (
                <Button asChild variant="outline">
                  <Link
                    to={analysisLineHref(
                      start,
                      side,
                      state.moves.map((m) => m.uci),
                    )}
                  >
                    <Icon name="analysis" />
                    Analyse
                  </Link>
                </Button>
              )}
              {!drill && (
                <Button variant="outline" onClick={setUp}>
                  Change strength
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid gap-3 text-sm">
            <p className="min-h-5" role="status">
              {error ? (
                <span className="text-destructive">{error}</span>
              ) : giveUp ? (
                'Resign this game?'
              ) : myTurn ? (
                'Your move.'
              ) : (
                <span className="text-muted-foreground">{SIDE_NAME[other(side)]} is thinking…</span>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              {error ? (
                <Button onClick={retry}>Try again</Button>
              ) : giveUp ? (
                <>
                  <Button
                    variant="danger"
                    onClick={() => {
                      setGiveUp(false);
                      go({ ...state, resigned: true });
                    }}
                  >
                    Resign
                  </Button>
                  <Button variant="outline" onClick={() => setGiveUp(false)}>
                    Keep playing
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" disabled={!canTakeBack(state)} onClick={() => go(takeBack(state))}>
                    <Icon name="undo" />
                    Take back
                  </Button>
                  <Button variant="outline" disabled={!state.moves.length} onClick={() => restart()}>
                    <Icon name="retry" />
                    Restart
                  </Button>
                  <Button variant="outline" onClick={() => setGiveUp(true)}>
                    <Icon name="flag" />
                    Resign
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        {drill?.solution && (
          <div className="text-sm">
            <Button variant="link" className="h-auto p-0" onClick={() => setShowing(true)}>
              Show how it&apos;s done
            </Button>
          </div>
        )}

        {rows.length > 0 && (
          <ol
            ref={list}
            aria-label="Moves"
            className="grid max-h-60 min-h-0 content-start gap-y-1 overflow-y-auto border-t border-border pt-3 text-sm tabular-nums review-wide:max-h-none review-wide:flex-1"
          >
            {rows.map((r, i) => (
              <li key={i} className="grid grid-cols-[2.5rem_1fr_1fr]">
                <span className="text-muted-foreground">{r.no}.</span>
                <span>{r.white ?? '…'}</span>
                <span>{r.black}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
