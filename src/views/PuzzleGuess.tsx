import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Card, CardHeader } from '@/components/ui/card';
import { Tile } from '@/components/ui/tile';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { db, type Game } from '../db/schema';
import { loadPrefs } from '../engine/prefs';
import { dayLabel } from '../import/dates';
import { guessable, guessScore, judgeGuess, loadGuess, saveGuess } from '../puzzles/guess';
import { usePuzzlePrefs } from '../puzzles/prefs';
import { PuzzleHead, SideKing } from '../puzzles/ui/common';
import { PUZZLE_BOARD, PUZZLE_GRID_TITLED, PUZZLE_PANEL } from '../puzzles/ui/layout';
import { PuzzleLoading } from '../puzzles/ui/Loading';
import { ARROW, MARK } from '../review/arrows';
import Board, { type BoardArrow } from '../review/Board';
import { buildReview, uciToSan } from '../review/buildReview';
import { keyIsTaken } from '../review/keys';
import type { GameReview, MoveReview, StoredReview } from '../review/types';
import TypedMove from '../review/ui/TypedMove';
import { soundForSan, useSounds } from '../review/ui/useSounds';
import { count_ } from '../ui/format';
import Icon from '../ui/Icon';

const PAGE = 20;
const RESULT = {
  win: { label: 'Won', variant: 'win' },
  loss: { label: 'Lost', variant: 'loss' },
  draw: { label: 'Drawn', variant: 'draw' },
} as const;

/** /puzzles/guess: pick a reviewed game. */
export default function PuzzleGuess() {
  const [limit, setLimit] = useState(PAGE);
  const [saved] = useState(loadGuess);
  const games = useLiveQuery(
    () =>
      db.gameFacts
        .where('[reviewed+playedAt]')
        .between([1, Dexie.minKey], [1, Dexie.maxKey])
        .reverse()
        .filter((f) => !!f.myResult)
        .limit(limit + 1)
        .toArray(),
    [limit],
  );
  // the list stays up while more of it is read
  const [last, setLast] = useState(games);
  if (games && games !== last) setLast(games);
  const rows = games ?? last;
  return (
    <>
      <PuzzleHead title="Guess the move" sub="Play through a reviewed game and find each move. Unrated" />
      {rows && !rows.length && (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="No reviewed games yet"
            className="max-sm:p-4"
            actions={
              <Button asChild>
                <Link to="/games">Go to games</Link>
              </Button>
            }
          >
            Review a game first. Your guesses are judged by its analysis.
          </EmptyState>
        </Card>
      )}
      {!!rows?.length && (
        <Card flush>
          <CardHeader>
            <div>
              <h2>Pick a game</h2>
              <p>Any other one from its review page</p>
            </div>
          </CardHeader>
          <ul className="m-0 list-none p-0">
            {rows.slice(0, limit).map((g) => (
              <li key={g.id} className="border-t border-border">
                <Link
                  to={`/puzzles/guess/${g.id}`}
                  className="flex items-center gap-3 px-5 py-2.5 text-foreground no-underline hover:bg-muted"
                >
                  <span className="min-w-0 flex-1">
                    <b className="block truncate font-semibold">vs {g.opponent ?? 'unknown'}</b>
                    <small className="block truncate text-xs text-muted-foreground">
                      {[dayLabel(g), g.opening.name, g.plies && `${Math.ceil(g.plies / 2)} moves`]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  {saved?.gameId === g.id && <Badge variant="tag">{saved.guesses.length} guessed</Badge>}
                  <Badge variant={RESULT[g.myResult!].variant}>{RESULT[g.myResult!].label}</Badge>
                  <Icon name="chevron" size="sm" />
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > limit && (
            <div className="border-t border-border p-3 text-center">
              <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
                Show more
              </Button>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

interface Loaded {
  game: Game;
  stored: StoredReview;
  review: GameReview;
}

/** /puzzles/guess/:id */
export function PuzzleGuessGame() {
  const { id = '' } = useParams();
  /** null: no such game, or no review of it */
  const [loaded, setLoaded] = useState<Loaded | null>();
  useEffect(() => {
    let live = true;
    setLoaded(undefined);
    void Promise.all([db.games.get(id), db.reviews.get(id)])
      .then(([game, stored]) =>
        game && stored ? { game, stored, review: buildReview(game, stored.plies, loadPrefs().method) } : null,
      )
      .catch(() => null) // a damaged review
      .then((l) => live && setLoaded(l));
    return () => {
      live = false;
    };
  }, [id]);
  const game = loaded?.game;
  return (
    <>
      <PuzzleHead
        title="Guess the move"
        sub={
          game &&
          `${game.opponent ? `vs ${game.opponent}` : `${game.white} vs ${game.black}`}, ${dayLabel(game)}. Unrated`
        }
      />
      {loaded === undefined ? (
        <PuzzleLoading label="Loading the game…" />
      ) : loaded ? (
        <Guessing key={id} {...loaded} />
      ) : (
        <Card className="p-0 max-sm:p-0">
          <EmptyState
            title="This game has no review"
            className="max-sm:p-4"
            actions={
              <>
                <Button asChild>
                  <Link to={`/game/${id}/review`}>Open the game</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/puzzles/guess">Other games</Link>
                </Button>
              </>
            }
          >
            Your guesses are judged by the review of the game.
          </EmptyState>
        </Card>
      )}
    </>
  );
}

const VERDICT = {
  best: { title: 'Best move', tone: 'ok', icon: 'check' },
  good: { title: 'Good move', tone: 'ok', icon: 'check' },
  bad: { title: 'Not a good move', tone: 'danger', icon: 'x' },
  unknown: { title: "Can't tell", tone: 'muted', icon: 'scale' },
} as const;

const squares = (uci: string) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
/** a review names the best move only when the game had another one */
const bestOf = (m: MoveReview) => m.bestSan ?? m.san;
const numbered = (m: MoveReview, first = true) =>
  `${m.color === 'w' ? `${Math.ceil(m.ply / 2)}. ` : first ? `${Math.ceil(m.ply / 2)}... ` : ''}${m.san}`;

function Guessing({ game, stored, review }: Loaded) {
  const mark = { gameId: game.id, review: stored.createdAt };
  const [saved] = useState(() => {
    const g = loadGuess();
    return g?.gameId === mark.gameId && g.review === mark.review ? g : undefined;
  });
  const [side, setSide] = useState<'w' | 'b'>(
    () => saved?.side ?? (game.myColor ? (game.myColor[0] as 'w' | 'b') : game.result === '0-1' ? 'b' : 'w'),
  );
  const [guesses, setGuesses] = useState<string[]>(saved?.guesses ?? []);
  /** the answer to the last guess is shown */
  const [shown, setShown] = useState(false);
  const [prefs] = usePuzzlePrefs();
  const sound = useSounds(prefs.sounds);

  const moves = useMemo(() => guessable(review, side, game.opening.plies), [review, side, game]);
  const at = guesses.length - (shown ? 1 : 0);
  const move = moves[at] as MoveReview | undefined;
  const score = useMemo(() => guessScore(moves, guesses.slice(0, moves.length)), [moves, guesses]);
  const guess = shown ? guesses[at] : undefined;
  const verdict = move && guess && judgeGuess(move, guess);
  const lastMove = review.moves[review.moves.length - 1] as MoveReview | undefined;
  /** the game between the move guessed before this one and here, so that the jump can be followed */
  const between = move && at > 0 && !shown ? review.moves.slice(moves[at - 1].ply - 1, move.ply - 1) : [];

  const keep = (list: string[], s = side) => {
    setGuesses(list);
    // the finished game too: its result is there again after a look at one of the moves
    saveGuess(list.length ? { ...mark, side: s, guesses: list } : undefined);
  };
  const play = (uci: string) => {
    if (!move || shown) return;
    sound(soundForSan(uciToSan(move.fenBefore, uci) ?? ''));
    keep([...guesses, uci]);
    setShown(true);
  };
  const restart = (s = side) => {
    if (guesses.length && move && !window.confirm('Start over? Your guesses in this game are dropped.')) return;
    setSide(s);
    setShown(false);
    keep([], s);
  };
  const next = () => setShown(false);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!shown || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    // Enter in the empty typed-move field goes on too: the hands are on the keyboard then
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && e.target.form && !e.target.value) return next();
    if (keyIsTaken(e)) return;
    if (e.key.toLowerCase() === 'n' || (e.key === 'Enter' && !(e.target as HTMLElement).closest?.('button, a'))) {
      e.preventDefault();
      next();
    }
  });
  useEffect(() => {
    const fn = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const before = move ? (review.moves[move.ply - 2] as MoveReview | undefined) : lastMove;
  const board = {
    fen: move?.fenBefore ?? lastMove?.fenAfter ?? stored.plies[0].fen,
    lastMove: before && squares(before.uci),
    onMove: move && !shown ? play : undefined,
    movable: side,
  };
  const arrows: BoardArrow[] = [];
  if (move && guess) {
    if (move.uci !== move.bestUci) arrows.push({ ...squares(move.uci), color: ARROW.alternative });
    if (verdict === 'bad' && guess !== move.uci) arrows.push({ ...squares(guess), color: MARK.wrong });
    arrows.push({ ...squares(move.bestUci!), color: ARROW.best });
  }
  const reviewAt = (m: MoveReview) => `/game/${game.id}/review?ply=${m.ply}`;
  return (
    <div className={PUZZLE_GRID_TITLED}>
      <Card className={PUZZLE_BOARD}>
        <Board {...board} orientation={side === 'w' ? 'white' : 'black'} arrows={arrows} />
        <TypedMove {...board} san={before?.san} />
      </Card>
      <div className={PUZZLE_PANEL}>
        {!moves.length ? (
          <Card>
            <p className="text-sm text-muted-foreground">There is no move to guess for this side in this game.</p>
          </Card>
        ) : !move ? (
          <Card>
            <h2 className="text-lg">{score.pct === undefined ? 'Done' : `You scored ${score.pct}%`}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {score.gamePct !== undefined && `The moves of the game score ${score.gamePct}%. `}
              {score.best} best, {score.good} good, {score.bad} not good
              {score.unknown > 0 && `, ${score.unknown} not counted`}.
            </p>
            {score.missed.length > 0 && (
              <ul className="m-0 mt-3 grid list-none gap-0.5 border-t border-border p-0 pt-2.5 text-sm">
                {score.missed.map(({ move: m, uci }) => (
                  <li key={m.ply}>
                    <Link
                      to={reviewAt(m)}
                      className="flex items-baseline gap-2 rounded-md px-2 py-1.5 text-foreground no-underline hover:bg-muted"
                    >
                      <span className="w-9 shrink-0 text-muted-foreground tabular-nums">
                        {Math.ceil(m.ply / 2)}
                        {m.color === 'w' ? '.' : '...'}
                      </span>
                      <span className="flex-1">
                        You guessed <b className="font-semibold">{uciToSan(m.fenBefore, uci)}</b>
                      </span>
                      <span className="text-muted-foreground">best {bestOf(m)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
              <Button asChild>
                <Link to="/puzzles/guess">Another game</Link>
              </Button>
              <Button variant="outline" onClick={() => restart()}>
                <Icon name="retry" />
                Again
              </Button>
              <Button asChild variant="outline">
                <Link to={`/game/${game.id}/review`}>Open the review</Link>
              </Button>
            </div>
          </Card>
        ) : (
          <Card
            className={cn(
              verdict && (verdict === 'bad' ? 'border-destructive/60' : verdict !== 'unknown' && 'border-ok'),
            )}
          >
            <div className="flex items-center gap-3" role="status">
              {verdict ? (
                <Tile tone={VERDICT[verdict].tone}>
                  <Icon name={VERDICT[verdict].icon} />
                </Tile>
              ) : (
                <SideKing side={side} />
              )}
              <div>
                <b className="block font-semibold">
                  {verdict === 'best' && guess !== move.bestUci
                    ? 'As good as the best move'
                    : verdict
                      ? VERDICT[verdict].title
                      : `Your move as ${side === 'w' ? 'White' : 'Black'}`}
                </b>
                <small className="block text-xs text-muted-foreground">
                  {!guess
                    ? `Move ${at + 1} of ${moves.length}`
                    : verdict === 'unknown'
                      ? `${uciToSan(move.fenBefore, guess)} is not in the stored analysis, so it doesn't count.`
                      : guess === move.uci
                        ? 'The same as in the game.'
                        : `You guessed ${uciToSan(move.fenBefore, guess)}.`}
                </small>
              </div>
            </div>
            {guess ? (
              <p className="mt-3 text-sm">
                {guess !== move.bestUci && (
                  <>
                    {verdict === 'best' ? "The engine's first choice was" : 'Best was'}{' '}
                    <b className="font-semibold">{bestOf(move)}</b>
                    {move.uci === move.bestUci ? ', as in the game.' : '. '}
                  </>
                )}
                {guess !== move.uci && move.uci !== move.bestUci && (
                  <>
                    The game went <b className="font-semibold">{move.san}</b>.
                  </>
                )}
              </p>
            ) : (
              between.length > 0 && (
                <p className="mt-3 text-sm text-muted-foreground">
                  The game went on: {between.map((m, k) => numbered(m, k === 0)).join(' ')}
                </p>
              )
            )}
            {shown && (
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button onClick={next} title="Next move (N or Enter)">
                  {guesses.length < moves.length ? 'Next move' : 'See the result'}
                  <Icon name="next" />
                </Button>
              </div>
            )}
          </Card>
        )}
        <Card>
          {score.pct !== undefined && !!move && (
            <div className="setting">
              <div>
                <b>Score so far</b>
                <small>
                  {count_(guesses.length, 'move')} guessed. The game&apos;s own moves: {score.gamePct}%
                </small>
              </div>
              <span className="big text-xl leading-[1.1]">{score.pct}%</span>
            </div>
          )}
          <div className="setting">
            <div>
              <b>Guess for</b>
            </div>
            <ButtonGroup aria-label="Guess for" className="flex-nowrap">
              {(['w', 'b'] as const).map((s) => (
                <ButtonGroupItem key={s} active={side === s} onClick={() => s !== side && restart(s)}>
                  {s === 'w' ? 'White' : 'Black'}
                </ButtonGroupItem>
              ))}
            </ButtonGroup>
          </div>
        </Card>
      </div>
    </div>
  );
}
