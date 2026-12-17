import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Chip } from '@/components/ui/chip';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tile } from '@/components/ui/tile';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';
import { loadPrefs } from '../../engine/prefs';
import { ARROW, engineArrows } from '../../review/arrows';
import Board, { type BoardArrow } from '../../review/Board';
import { useLiveEngine } from '../../review/useLiveEngine';
import { formatScore } from '../../review/winProbability';
import Icon from '../../ui/Icon';
import { requestPuzzle } from '../client';
import { provisional } from '../glicko';
import { retryMyPuzzles, useMyPuzzles } from '../myPuzzles';
import { DIFFICULTIES, difficultyOffset, usePuzzlePrefs, type Difficulty } from '../prefs';
import { expectedMove, solutionFens, type MoveResult, type SolveState } from '../solve';
import { puzzleStore, recordSolve, usePuzzleProfile } from '../store';
import { angleLabel, openingName, themeInfo } from '../themes';
import type { Angle, Puzzle, PuzzleAttempt, PuzzleMode } from '../types';
import { useFlash, usePuzzleMeta, useSolver } from './hooks';
import { NotInstalled } from './common';
import { LoadingBoard, SolveSkeleton } from './Loading';

const RED = '#c4493b';
const GREEN = '#2f8f5b';
const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';
/** A puzzle fetched ahead is still used if the target rating moved less than this since. */
const AHEAD_TOLERANCE = 100;
const MINE_FAILED = { text: "Couldn't read the puzzles from your games.", retry: true };
const CTL_BTN = 'h-9 min-w-10 px-2.5 @max-[500px]:min-w-0 @max-[500px]:flex-1 @max-[500px]:px-0';

interface Props {
  angle: Angle;
  /** a single fixed puzzle (replay, daily, deep link) */
  fixed?: Puzzle;
  fixedMode?: PuzzleMode;
}

export default function Trainer({ angle, fixed, fixedMode }: Props) {
  const isMine = angle === 'mine';
  const meta = usePuzzleMeta();
  const { puzzles: mine, failed: mineFailed } = useMyPuzzles(isMine && !fixed);
  const profile = usePuzzleProfile();
  const [prefs, setPrefs] = usePuzzlePrefs();
  const navigate = useNavigate();

  const [puzzle, setPuzzle] = useState<Puzzle | undefined>(fixed);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ text: string; retry: boolean }>();
  const [done, setDone] = useState<PuzzleAttempt>();
  const [last, setLast] = useState<MoveResult>();
  const [hint, setHint] = useState(0);
  /** a hint or the solution was used on this puzzle, so it does not count as solved */
  const [hinted, setHinted] = useState(false);
  const [viewIdx, setViewIdx] = useState(-1);
  const [engineOn, setEngineOn] = useState(false);
  const [vote, setVote] = useState<1 | -1>();
  const [flash, showFlash] = useFlash();

  const seen = useRef<Set<string> | null>(null);
  const recorded = useRef<string | null>(null);
  const started = useRef(0);
  /** numbers the requests for a puzzle, so only the latest one is shown */
  const request = useRef(0);
  /** the next puzzle, fetched while this one is being solved */
  const ahead = useRef<{ key: string; target: number; puzzle: Promise<Puzzle | undefined> } | null>(null);

  const mode: PuzzleMode = fixedMode ?? (isMine ? 'mine' : prefs.rated ? 'rated' : 'casual');
  const target = Math.round((profile?.rating ?? 1500) + difficultyOffset(prefs.difficulty));

  // ---- choosing the next puzzle
  const color = prefs.color === 'any' ? undefined : prefs.color;
  const pickKey = `${angle}|${prefs.difficulty}|${prefs.color}`;
  const fits = useCallback(
    (a: { key: string; target: number }) => a.key === pickKey && Math.abs(a.target - target) <= AHEAD_TOLERANCE,
    [pickKey, target],
  );
  const next = useCallback(async () => {
    if (fixed) {
      void navigate('/puzzles');
      return;
    }
    if (isMine ? !mine : !meta) return;
    const n = ++request.current;
    setError(undefined);
    setLoading(true);
    try {
      const exclude = (seen.current ??= await puzzleStore.seenIds());
      let p: Puzzle | undefined;
      if (mine) {
        p = mine.find((x) => !exclude.has(x.id)) ?? mine[Math.floor(Math.random() * mine.length)];
      } else {
        const a = ahead.current;
        ahead.current = null;
        if (a && fits(a)) p = await a.puzzle.catch(() => undefined);
        if (!p || exclude.has(p.id)) p = await requestPuzzle({ angle, target, exclude, color });
      }
      if (n !== request.current) return;
      if (p) setPuzzle(p);
      else setError({ text: 'No puzzles left for this selection.', retry: false });
    } catch {
      if (n === request.current)
        setError({ text: "Couldn't load a puzzle. Check your connection, then try again.", retry: true });
    } finally {
      if (n === request.current) setLoading(false);
    }
  }, [fixed, navigate, isMine, mine, meta, fits, angle, target, color]);

  // Fetch the next puzzle while this one is solved, and again if the result moves the rating far from it.
  // Failures are ignored: `next` then asks again.
  const fetchAhead = useEffectEvent(() => {
    if (!puzzle || !seen.current || (ahead.current && fits(ahead.current))) return;
    const p = requestPuzzle({ angle, target, exclude: new Set(seen.current).add(puzzle.id), color });
    p.catch(() => undefined);
    ahead.current = { key: pickKey, target, puzzle: p };
  });
  useEffect(() => {
    if (!fixed && !isMine) fetchAhead();
  }, [puzzle, pickKey, target, fixed, isMine]);

  // first puzzle once the inputs are ready; a new one when the angle changes
  const readyKey = fixed
    ? fixed.id
    : `${angle}|${isMine ? mine !== undefined : Boolean(meta)}|${profile !== undefined}`;
  // An effect event, so a new rating or preference does not swap the puzzle being solved.
  const loadFirst = useEffectEvent(() => {
    if (fixed) {
      setPuzzle(fixed);
      return;
    }
    setPuzzle(undefined);
    if ((isMine ? mine : meta) && profile) void next();
  });
  useEffect(() => {
    loadFirst();
  }, [readyKey]);

  // reset per puzzle
  useEffect(() => {
    recorded.current = null;
    started.current = 0;
    setDone(undefined);
    setLast(undefined);
    setHint(0);
    setHinted(false);
    setViewIdx(-1);
    setEngineOn(false);
    setVote(undefined);
  }, [puzzle]);

  const record = useCallback(
    async (p: Puzzle, solved: boolean, usedHint: boolean) => {
      if (recorded.current === p.id) return;
      recorded.current = p.id;
      seen.current?.add(p.id);
      const a = await recordSolve(p, {
        mode,
        solved,
        hinted: usedHint,
        ms: started.current ? performance.now() - started.current : 0,
      });
      setDone(a);
    },
    [mode],
  );

  const onResult = useCallback(
    (r: MoveResult, s: SolveState) => {
      setLast(r);
      setHint(0);
      if (r === 'wrong') void record(s.puzzle, false, hinted);
      if (r === 'solved') void record(s.puzzle, !s.failed && !hinted, hinted);
    },
    [record, hinted],
  );

  const solver = useSolver(puzzle, { sounds: prefs.sounds, onResult });
  const st = solver.state;
  useEffect(() => {
    if (st && !started.current) started.current = performance.now();
  }, [st]);

  const finished = st?.status === 'solved';
  const clean = finished && !st.failed && !hinted;
  const line = useMemo(() => (puzzle && finished ? solutionFens(puzzle) : []), [puzzle, finished]);
  useEffect(() => {
    if (finished) setViewIdx(line.length - 1);
  }, [finished, line.length]);

  // auto-next after a clean solve
  useEffect(() => {
    if (!clean || !prefs.autoNext || fixed) return;
    const h = window.setTimeout(() => void next(), 1000);
    return () => window.clearTimeout(h);
  }, [clean, prefs.autoNext, fixed, next]);

  const doPlay = (uci: string) => {
    const r = solver.play(uci);
    if (r === 'wrong') showFlash(uci);
  };
  const doHint = () => {
    setHinted(true);
    setHint((h) => Math.min(2, h + 1));
  };
  const doSolution = () => {
    setHinted(true);
    if (puzzle) void record(puzzle, false, true);
    solver.giveUp();
  };

  // ---- board
  const viewing = finished && viewIdx >= 0 && line[viewIdx];
  const boardFen = viewing ? line[viewIdx].fen : solver.fen;
  const lastUci = viewing ? line[viewIdx].uci : st?.last;
  const live = useLiveEngine(engineOn && finished, engineOn && finished ? boardFen : null, 2, loadPrefs().engine);
  const arrows: BoardArrow[] = [];
  const marks: { square: string; color: string }[] = [];
  const exp = st ? expectedMove(st) : undefined;
  if (st?.status === 'play' && exp && hint >= 1) marks.push({ square: exp.slice(0, 2), color: GREEN });
  if (st?.status === 'play' && exp && hint >= 2)
    arrows.push({ from: exp.slice(0, 2), to: exp.slice(2, 4), color: ARROW.best });
  if (flash) marks.push({ square: flash.slice(0, 2), color: RED }, { square: flash.slice(2, 4), color: RED });
  const top = live.fen === boardFen ? live.lines[0] : undefined;
  if (engineOn && top) arrows.push(...engineArrows(boardFen, live.lines, { max: 1 }));

  // keyboard: arrows step through the solution once solved
  useEffect(() => {
    if (!finished) return;
    const fn = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, select, textarea')) return;
      if (e.key === 'ArrowLeft') setViewIdx((i) => Math.max(0, i - 1));
      if (e.key === 'ArrowRight') setViewIdx((i) => Math.min(line.length - 1, i + 1));
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [finished, line.length]);

  if (!isMine && meta === null && !fixed) return <NotInstalled />;
  if (isMine && mine && !mine.length) {
    return (
      <Card className="p-0 max-sm:p-0">
        <EmptyState
          title="No puzzles from your games yet"
          className="max-sm:p-4"
          actions={
            <Button asChild>
              <Link to="/games">Go to games</Link>
            </Button>
          }
        >
          Review some games first. Every mistake, miss and blunder you make becomes a puzzle here.
        </EmptyState>
      </Card>
    );
  }

  const solverSide = st?.color ?? (puzzle ? (puzzle.fen.split(' ')[1] === 'w' ? 'b' : 'w') : 'w');
  const side = solverSide === 'w' ? 'White' : 'Black';
  const failed = isMine && mineFailed && !mine ? MINE_FAILED : error;
  const tryAgain = () => (isMine && !mine ? retryMyPuzzles() : void next());
  const delta =
    done?.ratingAfter !== undefined && done.ratingBefore !== undefined
      ? done.ratingAfter - done.ratingBefore
      : undefined;

  return (
    <div className="review puzzle">
      <div className="boardcol">
        <LoadingBoard
          busy={loading || (!puzzle && !failed)}
          hasPuzzle={Boolean(puzzle)}
          label={
            isMine
              ? 'Collecting puzzles from your games…'
              : profile
                ? `Finding a puzzle near ${target}…`
                : 'Finding a puzzle…'
          }
          slowLabel={isMine ? 'Still going through your games…' : undefined}
        >
          <Board
            fen={puzzle ? boardFen : EMPTY_FEN}
            orientation={solverSide === 'w' ? 'white' : 'black'}
            lastMove={lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : undefined}
            onMove={st?.status === 'play' && !st.pending ? doPlay : undefined}
            movable={solverSide}
            marks={marks}
            arrows={arrows}
          />
        </LoadingBoard>
        {finished && line.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5 @max-[500px]:flex-nowrap @max-[500px]:gap-1">
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => setViewIdx(0)}
              disabled={viewIdx <= 0}
              aria-label="First move"
            >
              <Icon name="first" />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => setViewIdx((i) => Math.max(0, i - 1))}
              disabled={viewIdx <= 0}
              aria-label="Previous move"
            >
              <Icon name="prev" />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => setViewIdx((i) => Math.min(line.length - 1, i + 1))}
              disabled={viewIdx >= line.length - 1}
              aria-label="Next move"
            >
              <Icon name="next" />
            </Button>
            <Button
              className={CTL_BTN}
              variant="outline"
              onClick={() => setViewIdx(line.length - 1)}
              disabled={viewIdx >= line.length - 1}
              aria-label="Last move"
            >
              <Icon name="last" />
            </Button>
          </div>
        )}
      </div>

      <div className="sidecol">
        <Card
          className={cn(
            finished
              ? clean
                ? 'border-ok'
                : 'border-destructive/60'
              : st?.status === 'wrong' && 'border-destructive/60',
          )}
        >
          {!puzzle ? (
            failed ? (
              <div role="alert">
                <p className="text-sm text-muted-foreground">{failed.text}</p>
                {failed.retry && (
                  <Button className="mt-3" onClick={tryAgain}>
                    <Icon name="retry" />
                    Try again
                  </Button>
                )}
              </div>
            ) : (
              <SolveSkeleton />
            )
          ) : finished ? (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                <Tile tone={clean ? 'ok' : 'soft'}>
                  <Icon name={clean ? 'check' : 'eye'} />
                </Tile>
                <div>
                  <b>{clean ? 'Success!' : 'Puzzle complete'}</b>
                  <small>
                    {clean
                      ? 'You found the whole line.'
                      : 'Not solved this time. Step through the line to see the idea.'}
                  </small>
                </div>
                {delta !== undefined && (
                  <Badge variant={delta >= 0 ? 'win' : 'loss'} className="ml-auto text-sm">
                    {delta >= 0 ? '+' : ''}
                    {delta}
                  </Badge>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button onClick={() => void next()} disabled={loading}>
                  {fixed ? 'More puzzles' : error?.retry ? 'Try again' : 'Next puzzle'}
                  {loading ? <Spinner /> : <Icon name="next" />}
                </Button>
                <Button
                  variant="outline"
                  className={engineOn ? 'border-primary bg-accent text-primary' : undefined}
                  onClick={() => setEngineOn((v) => !v)}
                >
                  <Icon name="cpu" />
                  {engineOn ? 'Hide engine' : 'Engine'}
                </Button>
              </div>
              {error && (
                <p className="mt-2 text-sm text-muted-foreground" role="alert">
                  {error.text}
                </p>
              )}
              {engineOn && (
                <p className="mt-2 text-sm text-muted-foreground">
                  {live.status === 'error' ? (
                    live.error
                  ) : top ? (
                    <>
                      Stockfish <b className="evalnow">{formatScore({ cp: top.cp, mate: top.mate })}</b> · depth{' '}
                      {top.depth}
                    </>
                  ) : (
                    'Starting engine…'
                  )}
                </p>
              )}
            </>
          ) : st?.status === 'wrong' ? (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                <Tile tone="danger">
                  <Icon name="x" />
                </Tile>
                <div>
                  <b>That's not the move</b>
                  <small>{done && mode === 'rated' ? 'Puzzle failed. ' : ''}Try something else.</small>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button onClick={solver.retry}>Try again</Button>
                <Button variant="outline" onClick={doSolution}>
                  <Icon name="eye" />
                  View solution
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 [&_b]:block [&_b]:font-semibold [&_small]:block [&_small]:text-xs [&_small]:text-muted-foreground">
                <Tile tone="soft">
                  <i
                    className={cn(
                      'inline-block size-4 rounded-[3px] border',
                      solverSide === 'b' ? 'border-[#56635c] bg-[#1b1f1d]' : 'border-[#a7b0ab] bg-[#fafafa]',
                    )}
                  />
                </Tile>
                <div>
                  <b>{!st ? 'Get ready…' : last === 'correct' ? 'Best move! Keep going…' : 'Your turn'}</b>
                  <small>Find the best move for {side}.</small>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Button variant="outline" onClick={doHint} disabled={!st || hint >= 2}>
                  <Icon name="bulb" />
                  {hint ? 'More help' : 'Hint'}
                </Button>
                <Button variant="outline" onClick={doSolution} disabled={!st}>
                  <Icon name="eye" />
                  View solution
                </Button>
              </div>
            </>
          )}
          {finished && line.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-0.5 border-t border-border pt-2.5 text-sm">
              {line.map((m, i) => (
                <button
                  key={i}
                  className={cn(
                    'inline cursor-pointer rounded-sm border border-transparent bg-transparent px-1 py-0 font-medium hover:border-primary hover:bg-card',
                    i === viewIdx && 'border-primary bg-card',
                    i === 0 && 'text-muted-foreground',
                  )}
                  onClick={() => setViewIdx(i)}
                >
                  {moveNumber(puzzle!.fen, i)}
                  {m.san}
                </button>
              ))}
            </div>
          )}
        </Card>

        {finished && puzzle && (
          <PuzzleInfo
            puzzle={puzzle}
            attempt={done}
            vote={vote}
            onVote={(v) => {
              setVote(v);
              if (done?.id) void puzzleStore.setVote(done.id, v);
            }}
          />
        )}

        {!fixed && (
          <Card>
            <CardHeader>
              <div>
                <h2>{angleLabel(angle)}</h2>
                <p>
                  {mode === 'rated'
                    ? 'Rated'
                    : mode === 'mine'
                      ? 'From your reviewed games, unrated'
                      : 'Casual, unrated'}
                </p>
              </div>
              <Button asChild variant="outline">
                <Link to="/puzzles/themes">Change</Link>
              </Button>
            </CardHeader>
            {!isMine && (
              <>
                <div className="setting">
                  <div>
                    <b>Your puzzle rating</b>
                    <small>{profile ? `${profile.games} rated puzzles` : ''}</small>
                  </div>
                  <span className="big text-xl leading-[1.1]">
                    {profile ? Math.round(profile.rating) : '—'}
                    {profile && provisional(profile) ? '?' : ''}
                  </span>
                </div>
                <div className="setting">
                  <div>
                    <b>Difficulty</b>
                    <small>Around {target}</small>
                  </div>
                  <Select value={prefs.difficulty} onValueChange={(v) => setPrefs({ difficulty: v as Difficulty })}>
                    <SelectTrigger aria-label="Difficulty">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DIFFICULTIES.map((d) => (
                        <SelectItem key={d.k} value={d.k}>
                          {d.label}
                          {d.offset ? ` (${d.offset > 0 ? '+' : ''}${d.offset})` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="setting">
                  <div>
                    <b>Play as</b>
                  </div>
                  <ButtonGroup aria-label="Play as">
                    {(['any', 'w', 'b'] as const).map((c) => (
                      <ButtonGroupItem key={c} active={prefs.color === c} onClick={() => setPrefs({ color: c })}>
                        {c === 'any' ? 'Either' : c === 'w' ? 'White' : 'Black'}
                      </ButtonGroupItem>
                    ))}
                  </ButtonGroup>
                </div>
                <div className="setting">
                  <div>
                    <b>Rated</b>
                    <small>Solved puzzles change your puzzle rating</small>
                  </div>
                  <Checkbox
                    checked={prefs.rated}
                    onCheckedChange={(v) => setPrefs({ rated: v === true })}
                    aria-label="Rated"
                  />
                </div>
              </>
            )}
            <div className="setting">
              <div>
                <b>Jump to next puzzle</b>
                <small>Right after a clean solve</small>
              </div>
              <Checkbox
                checked={prefs.autoNext}
                onCheckedChange={(v) => setPrefs({ autoNext: v === true })}
                aria-label="Jump to next puzzle"
              />
            </div>
            <div className="setting">
              <div>
                <b>Sounds</b>
              </div>
              <Checkbox
                checked={prefs.sounds}
                onCheckedChange={(v) => setPrefs({ sounds: v === true })}
                aria-label="Sounds"
              />
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

/** "1. " / "1... " prefix for the i-th move of the line, or "" mid-move-pair. */
function moveNumber(fen: string, i: number): string {
  const [, turn, , , , full] = fen.split(' ');
  const startPly = (Number(full) - 1) * 2 + (turn === 'b' ? 1 : 0);
  const ply = startPly + i;
  const n = Math.floor(ply / 2) + 1;
  if (ply % 2 === 0) return `${n}. `;
  return i === 0 ? `${n}… ` : '';
}

function PuzzleInfo({
  puzzle,
  attempt,
  vote,
  onVote,
}: {
  puzzle: Puzzle;
  attempt?: PuzzleAttempt;
  vote?: 1 | -1;
  onVote: (v: 1 | -1) => void;
}) {
  const themes = puzzle.themes.filter((t) => t !== 'mine');
  return (
    <Card>
      <CardHeader>
        <div>
          <h2>{puzzle.source === 'mine' ? 'From your game' : `Puzzle ${puzzle.id}`}</h2>
          <p>
            {puzzle.source === 'mine' ? (
              `Your rating then: ${puzzle.rating}`
            ) : (
              <>
                Rating <b>{puzzle.rating}</b> · played {puzzle.plays.toLocaleString()} times
              </>
            )}
          </p>
        </div>
        {puzzle.source === 'lichess' && attempt?.id !== undefined && (
          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="outline"
              size="icon"
              className={cn(vote === 1 && 'border-primary bg-accent text-primary')}
              onClick={() => onVote(1)}
              aria-label="Good puzzle"
              title="Good puzzle"
            >
              <Icon name="thumbup" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className={cn(vote === -1 && 'border-primary bg-accent text-primary')}
              onClick={() => onVote(-1)}
              aria-label="Bad puzzle"
              title="Bad puzzle"
            >
              <Icon name="thumbdown" />
            </Button>
          </div>
        )}
      </CardHeader>
      {themes.length > 0 && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          {themes.map((t) =>
            puzzle.source === 'lichess' ? (
              <Chip key={t} asChild>
                <Link to={`/puzzles/train/${t}`} title={themeInfo(t).desc}>
                  {themeInfo(t).name}
                </Link>
              </Chip>
            ) : (
              <Badge key={t} variant="tag">
                {themeInfo(t).name}
              </Badge>
            ),
          )}
        </div>
      )}
      {puzzle.openings[0] && puzzle.source === 'lichess' && (
        <p className="text-sm text-muted-foreground">
          Opening:{' '}
          <Link to={`/puzzles/train/opening:${puzzle.openings[0]}`}>
            {openingName(puzzle.openings[puzzle.openings.length - 1])}
          </Link>
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
        {puzzle.gameUrl && (
          <Button asChild variant="outline">
            <a href={puzzle.gameUrl} target="_blank" rel="noreferrer noopener">
              <Icon name="ext" />
              Source game on lichess
            </a>
          </Button>
        )}
        {puzzle.gameId && (
          <Button asChild variant="outline">
            <Link to={`/game/${puzzle.gameId}/review?ply=${(puzzle.ply ?? 1) - 1}`}>
              <Icon name="review" />
              Open in review
            </Link>
          </Button>
        )}
      </div>
    </Card>
  );
}
