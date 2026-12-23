import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { db } from '../db/schema';
import { loadPrefs } from '../engine/prefs';
import { openingAt } from '../openings/detectOpening';
import {
  bookLine,
  bookMoves,
  bookPlaces,
  exactLine,
  courseFamily,
  epdOf,
  formatSans,
  namedAt,
  openingData,
  ownFirst,
  puzzleTags,
  slugify,
  trapSide,
  type BookMove,
  type BookNode,
  type CourseInfo,
} from '../openings/courses';
import { familyOf } from '../openings/family';
import PitfallsPanel, { PitfallNote } from '../openings/PitfallsPanel';
import { coursePitfalls, pitfallsAt, pitfallUcis, playedPitfall, sharesAt, type Pitfall } from '../openings/pitfalls';
import CoursesFailed from '../openings/CoursesFailed';
import { addDemo, courseState, showLine, type CourseState } from '../openings/courseTree';
import { drillId } from '../openings/drillCard';
import Practice from '../openings/Practice';
import VariationsPanel from '../openings/VariationsPanel';
import { nextLine } from '../openings/repertoire';
import RepertoireBar from '../openings/RepertoireBar';
import { practiceHref, useRepertoireLines } from '../openings/repertoireLines';
import { drillHref, lineHref, useBook, useCourses } from '../openings/useCourses';
import { useNow } from '../openings/useDue';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { addMove, type TreeNode } from '../review/tree';
import { analysisHref } from '../review/analysisLink';
import { ARROW } from '../review/arrows';
import { useUiPrefs } from '../review/uiPrefs';
import { useTreeBoard } from '../review/useTreeBoard';
import { ClsDot } from '../review/ui/MoveCard';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import ShortMenu from '../review/ui/ShortMenu';
import TreeBoard, { TreeMoves } from '../review/ui/TreeBoard';
import {
  TREE_BOARD_CARD,
  TREE_GRID,
  TREE_HEADER,
  TREE_HEADLINE,
  TREE_PANEL_CARD,
  TREE_TITLE,
} from '../review/ui/treeLayout';
import Icon from '../ui/Icon';
import { usePageTitle } from '../ui/pageTitle';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';

/**
 * /openings/learn/:slug?m=<SAN moves joined by _>&ply=N — one opening family in the trainer. The book line (`m`,
 * extended along the course's main line) is loaded as the locked line of the move list; moving a piece explores a
 * variation, judged by the engine like on the analysis board. `ply` is the position it opens at; `pit` is a common
 * mistake made there, opened with its refutation; `as` the side to study it from, where that isn't the opening's own
 * (the one the user mostly has it from). The page stays mounted from line to line, and what the user added
 * stays in the tree (`courseTree.ts`).
 */
export default function OpeningCourse() {
  const { slug = '' } = useParams();
  const { courses, failed, retry } = useCourses();
  if (!courses) return failed ? <CoursesFailed retry={retry} /> : <Loading />;
  const course = courses.find((c) => c.slug === slug);
  if (!course)
    return (
      <Card>
        <EmptyState
          title="Opening not found"
          actions={
            <Button asChild variant="outline">
              <Link to="/openings/learn">All openings</Link>
            </Button>
          }
        >
          There is no opening at this address.
        </EmptyState>
      </Card>
    );
  return <CoursePage key={slug} course={course} />;
}

const Loading = () => (
  <div className={TREE_GRID} role="status" aria-label="Loading the opening">
    <Skeleton className="aspect-square w-full rounded-xl review-wide:row-span-2" />
    <Skeleton className="h-96 rounded-xl" />
  </div>
);

type Side = 'white' | 'black';
const sideParam = (v: string | null): Side | undefined => (v === 'white' || v === 'black' ? v : undefined);

function CoursePage({ course }: { course: CourseInfo }) {
  usePageTitle(course.family);
  const [params] = useSearchParams();
  const book = useBook(course);
  if (!book) return <Loading />;
  const m = params.get('m') ?? '';
  const as = sideParam(params.get('as'));
  if (params.get('practice') === '1') {
    const side = sideParam(params.get('side'));
    const line = { course, book, moves: m, side, as };
    return side && params.get('rep') === '1' ? (
      <RepertoirePractice key={`${m}|${side}`} {...line} side={side} />
    ) : (
      <PracticeLine key={`${m}|${side}`} {...line} />
    );
  }
  const ply = Number(params.get('ply')) || 0;
  return <CourseBoard course={course} book={book} moves={m} ply={ply} pit={params.get('pit') ?? ''} as={as} />;
}

interface PracticeLineProps {
  course: CourseInfo;
  book: BookNode;
  moves: string;
  side?: Side;
  as?: Side;
}

/** &rep=1: the line is one of the repertoire, which has the next one and is where it leads back to. */
function RepertoirePractice({ side, ...line }: PracticeLineProps & { side: Side }) {
  const { courses } = useCourses();
  const lines = useRepertoireLines(side, courses);
  const next = lines && nextLine(lines, new Date(), line.moves.split('_').join(' '));
  return <PracticeLine {...line} side={side} repertoire={{ next: next && practiceHref(next, side) }} />;
}

/**
 * ?practice=1: the line of `m` in practice mode, extended to the end of the book. With `side` it is the line of a review
 * card: exactly those moves, from that side, so the card is found again also after the book has grown.
 */
function PracticeLine({
  course,
  book,
  moves,
  side,
  as,
  repertoire,
}: PracticeLineProps & { repertoire?: { next?: string } }) {
  const navigate = useNavigate();
  const [line] = useState(
    () =>
      (side && exactLine(moves)) ||
      bookLine(book, moves, course.root, { side: as ?? course.side, data: openingData() }),
  );
  const named = namedAt(book, line);
  const cards = useLiveQuery(async () => {
    const list = await db.openingDrills.bulkGet(
      (['white', 'black'] as const).map((s) => drillId(course.slug, line, s)),
    );
    return list.filter((d) => !!d).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [course.slug, line]);
  /** by ply: the book's other sound moves there, which are no mistakes */
  const sound = useMemo(() => {
    const places = bookPlaces(book);
    const data = openingData();
    const c = new Chess();
    return line.map((san) => {
      const epd = epdOf(c.fen());
      c.move(san);
      const bad = pitfallsAt(data, epd).map((p) => p.san);
      return new Set(bookMoves(places.get(epd) ?? []).flatMap((m) => (bad.includes(m.san) ? [] : [m.uci])));
    });
  }, [book, line]);
  if (!cards) return null;
  return (
    <Practice
      course={course}
      sans={line}
      name={named?.name ?? course.family}
      // the side last practised, else the one that springs the trap or chooses the opening
      startSide={side ?? cards[0]?.side ?? (named?.trap ? trapSide(named, openingData()) : (as ?? course.side))}
      practised={cards.map((d) => d.side)}
      book={sound}
      repertoire={repertoire}
      onExit={() =>
        void navigate(repertoire ? `/openings/repertoire?side=${side}` : lineHref(course, { sans: line }, as), {
          replace: true,
        })
      }
    />
  );
}

type Tab = 'book' | 'lines' | 'pitfalls' | 'explorer';

const ROW =
  'flex w-full cursor-pointer items-baseline gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted';

/** What was open in each course, so that practising a line and coming back keeps the moves tried. Until a reload. */
const kept = new Map<string, CourseState>();

/** The line at `ply` with what the user added to `from`, or on the mistake `pit` made there with its refutation. */
function openAt(from: CourseState | undefined, book: BookNode, line: string[], ply: number, pit: string): CourseState {
  const s = from ? showLine(from, book, line, ply) : courseState(book, line, ply);
  const p = pit && pitfallsAt(openingData(), epdOf(s.tree.nodes[s.nodeId].fen)).find((x) => x.san === pit);
  return p ? addDemo(s, s.nodeId, pitfallUcis(p), 0) : s;
}

function CourseBoard({
  course,
  book,
  moves,
  ply,
  pit,
  as,
}: {
  course: CourseInfo;
  book: BookNode;
  moves: string;
  ply: number;
  pit: string;
  as?: Side;
}) {
  const navigate = useNavigate();
  const [prefs] = useState(loadPrefs);
  const [ui, setUi] = useUiPrefs();
  const meta = usePuzzleMeta();
  const places = useMemo(() => bookPlaces(book), [book]);
  /** by position, the first move order that reaches it */
  const positions = useMemo(() => new Map([...places].map(([epd, list]) => [epd, list[0].path])), [places]);
  const line = useMemo(
    () => bookLine(book, moves, course.root, { side: as ?? course.side, data: openingData() }),
    [book, moves, course, as],
  );
  const [state, setState] = useState<CourseState>(() => openAt(kept.get(course.slug), book, line, ply, pit));
  const { tree, nodeId, shapes } = state;
  const node = tree.nodes[nodeId];
  const [orientation, setOrientation] = useState<Side>(as ?? course.side);
  const [tab, setTab] = useState<Tab>(pit ? 'pitfalls' : 'book');

  // another line was picked, or the same one again: it takes the place of the one on the board, in the same tree
  const at = useLocation().key;
  const [shown, setShown] = useState(at);
  if (shown !== at) {
    setShown(at);
    setState((s) => openAt(s, book, line, ply, pit));
    if (pit) setTab('pitfalls');
  }
  useEffect(() => void kept.set(course.slug, state), [course.slug, state]);

  // The tabs are below the board where everything is one column: a pick there changes a board that may be off screen.
  const boardRef = useRef<HTMLDivElement>(null);
  const showBoard = useCallback(() => {
    const el = boardRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);
  // going back restores the scroll position instead (ui/scrollMemory.ts)
  const nav: string = useNavigationType();
  const back = nav === 'POP';
  const opened = useRef(at);
  useEffect(() => {
    if (opened.current !== at && !back) showBoard();
    opened.current = at;
  }, [at, back, showBoard]);

  const select = useCallback((id: string) => setState((s) => (s.tree.nodes[id] ? { ...s, nodeId: id } : s)), []);
  const flip = () => setOrientation((o) => (o === 'white' ? 'black' : 'white'));
  const onBoardMove = (uci: string) =>
    setState((s) => {
      const r = addMove(s.tree, s.nodeId, uci);
      return r ? { ...s, tree: r.tree, nodeId: r.id } : s;
    });

  const b = useTreeBoard({ tree, nodeId, select, onMove: onBoardMove, onFlip: flip, prefs, ui });
  const sans = useMemo(() => b.path.slice(1).map((id) => tree.nodes[id].san), [b.path, tree]);

  // ----- common mistakes: of the opening, at this position, and the moves of the line that lead to one
  const data = openingData();
  const pitfalls = useMemo(() => coursePitfalls(data, positions, course.root.length), [data, positions, course]);
  const pitsHere = useMemo(() => pitfallsAt(data, epdOf(node.fen)), [data, node.fen]);
  /** the mistake just played, kept while its refutation is stepped through */
  const made = useMemo(() => {
    const r = playedPitfall(
      data,
      b.path.slice(0, -1).map((id) => epdOf(tree.nodes[id].fen)),
      sans,
    );
    return r && { p: r.p, from: tree.nodes[b.path[r.at]] };
  }, [data, b.path, sans, tree]);
  const shares = useMemo(() => sharesAt(data, epdOf(node.fen)), [data, node.fen]);
  const marks = useMemo(() => {
    const out = new Map<string, string>();
    for (const n of Object.values(tree.nodes)) {
      const share = pitfallsAt(data, epdOf(n.fen)).reduce((s, p) => s + p.share, 0);
      if (share) out.set(n.id, `${share}% of club players go wrong on the next move`);
    }
    return out;
  }, [data, tree]);

  // ----- where the position stands in the book (by position, so another move order still finds it)
  const here = useMemo(() => {
    const list = places.get(epdOf(node.fen));
    return list && ownFirst(list, sans);
  }, [places, node.fen, sans]);
  const named = here && (here.find((p) => p.node.line)?.node.line ?? namedAt(book, here[0].path));
  const next = useMemo(() => here && bookMoves(here, data), [here, data]);
  /** the last book position on the way here, when this one is out of book */
  const left = useMemo(() => {
    if (here) return undefined;
    for (let i = b.path.length - 1; i > 0; i--) {
      if (positions.has(epdOf(tree.nodes[b.path[i - 1]].fen))) return tree.nodes[b.path[i]];
    }
    return undefined;
  }, [here, b.path, positions, tree]);
  /** another opening this position belongs to, deepest name on the way */
  const elsewhere = useMemo(() => {
    if (here) return undefined;
    for (let i = b.path.length - 1; i > 0; i--) {
      const o = openingAt(tree.nodes[b.path[i]].fen);
      if (o) {
        const family = courseFamily(familyOf(o.name));
        return family === course.family ? undefined : { ...o, slug: slugify(family) };
      }
    }
    return undefined;
  }, [here, b.path, tree, course.family]);

  const status = here
    ? named
      ? `${named.eco} ${named.name}`
      : course.family
    : left
      ? `Out of book since ${formatSans([left.san], left.ply - 1)}`
      : 'Out of book';

  // In the book the arrow is the book's: on to the next move of the line on the board, or else the most played one. The
  // engine has its say out of book, and when it is asked for (live engine, threats).
  const onward = next && (next.find((m) => m.uci === tree.nodes[node.children[0]]?.uci) ?? next[0]);
  const board =
    onward && ui.arrows && !b.liveOn
      ? { ...b, arrows: [{ from: onward.uci.slice(0, 2), to: onward.uci.slice(2, 4), color: ARROW.book }] }
      : b;

  /** a book move: in the tree already, step to it; otherwise the book line becomes the one through it */
  const playBook = (m: BookMove) => {
    showBoard();
    const there = node.children.find((id) => tree.nodes[id].uci === m.uci);
    if (there) return select(there);
    void navigate(lineHref(course, { sans: [...sans, m.san] }, as));
  };

  const now = useNow();
  const due = useLiveQuery(async () => {
    const list = await db.openingDrills
      .where('slug')
      .equals(course.slug)
      .filter((d) => d.due <= now.toISOString())
      .toArray();
    return list.length ? { count: list.length, first: list[0] } : null;
  }, [course.slug, now]);
  const tags = useMemo(() => (meta ? puzzleTags(course, meta.openings) : []), [course, meta]);
  const tabs: { k: Tab; label: string }[] = [
    { k: 'book', label: 'Book' },
    { k: 'lines', label: 'Variations' },
    ...(course.traps.length || pitfalls.length || pitsHere.length
      ? [{ k: 'pitfalls' as const, label: 'Pitfalls' }]
      : []),
    { k: 'explorer', label: 'Explorer' },
  ];

  const note = (p: Pitfall, from: TreeNode) => (
    <PitfallNote
      key={`${from.id}${p.san}`}
      p={p}
      fen={from.fen}
      ply={from.ply}
      orientation={orientation}
      onPlay={(ucis, i) => {
        setState((s) => addDemo(s, from.id, ucis, i));
        showBoard();
      }}
    />
  );
  const hereNotes = (made || pitsHere.length > 0) && (
    <div className="grid gap-1.5">
      {made && note(made.p, made.from)}
      {pitsHere.length > 0 && (
        <>
          {made && <h2 className="px-2 pt-1 text-xs font-semibold text-muted-foreground">On the next move</h2>}
          {pitsHere.map((p) => note(p, node))}
        </>
      )}
    </div>
  );

  return (
    <>
      <div className={TREE_GRID}>
        <header className={TREE_HEADER}>
          <div className={TREE_HEADLINE}>
            <ShortMenu />
            <Button asChild variant="outline" size="icon" aria-label="All openings" title="All openings">
              <Link to="/openings/learn">
                <Icon name="back" />
              </Link>
            </Button>
            <h1 className={TREE_TITLE}>{course.family}</h1>
          </div>
          <Button
            variant="outline"
            title="Play this line from memory; finished lines come back for review"
            onClick={() => void navigate(`${lineHref(course, { sans: line }, as)}&practice=1`)}
          >
            <Icon name="target" />
            Practice
          </Button>
          {due && (
            <Button
              asChild
              variant="outline"
              aria-label={`${due.count} ${due.count === 1 ? 'line' : 'lines'} of this opening due for review`}
              title={`${due.count} ${due.count === 1 ? 'line' : 'lines'} of this opening due for review`}
            >
              <Link to={drillHref(due.first)}>
                <Icon name="calendar" />
                {due.count}
              </Link>
            </Button>
          )}
          {tags.length > 0 && (
            <Button
              asChild
              variant="outline"
              size="icon"
              aria-label="Tactics: puzzles from games in this opening"
              title="Tactics: puzzles from games in this opening"
            >
              <Link to={`/puzzles/train/opening:${tags.join(',')}`}>
                <Icon name="puzzle" />
              </Link>
            </Button>
          )}
          <Button
            asChild
            variant="outline"
            size="icon"
            aria-label="Open this position in the analysis board"
            title="Open this position in the analysis board"
          >
            <Link to={analysisHref(node.fen, orientation)}>
              <Icon name="analysis" />
            </Link>
          </Button>
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={status}>
            {status}
          </p>
        </header>

        <Card ref={boardRef} className={cn(TREE_BOARD_CARD, 'scroll-mt-2')}>
          <TreeBoard
            b={board}
            orientation={orientation}
            ui={ui}
            onUi={setUi}
            shapes={shapes[node.id] ?? []}
            onShapes={(list) => setState((s) => ({ ...s, shapes: { ...s.shapes, [node.id]: list } }))}
            onClearShapes={
              Object.values(shapes).some((s) => s.length) ? () => setState((s) => ({ ...s, shapes: {} })) : undefined
            }
          />
        </Card>

        <Card flush className={TREE_PANEL_CARD}>
          {b.engineNotice && (
            <p className="border-b border-border px-4 py-2.5 text-sm text-muted-foreground">{b.engineNotice}</p>
          )}
          {b.engineError && (
            <p className="border-b border-border px-4 py-2.5 text-sm text-destructive">{b.engineError}</p>
          )}
          {!here && (
            <div className="border-b border-border bg-muted px-4 py-2.5 text-sm">
              <strong>Out of book.</strong>{' '}
              {left ? (
                <>
                  {formatSans([left.san], left.ply - 1)} is not in this opening&apos;s lines; the engine judges every
                  move from here.{' '}
                  <Button variant="link" className="h-auto p-0" onClick={() => left.parent && select(left.parent)}>
                    Back to the book
                  </Button>
                </>
              ) : (
                'The engine judges every move from here.'
              )}
              {elsewhere && (
                <>
                  {' '}
                  This is the{' '}
                  <Link
                    to={`/openings/learn/${elsewhere.slug}?m=${encodeURIComponent(sans.join('_'))}&ply=${sans.length}`}
                  >
                    {elsewhere.name}
                  </Link>
                  .
                </>
              )}
            </div>
          )}
          <TreeMoves<CourseState>
            b={b}
            ui={ui}
            orientation={orientation}
            update={setState}
            marks={marks}
            comments={false}
          />
          <RepertoireBar sans={sans} side={orientation} />
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v as Tab)}
            className="shrink-0 gap-0 border-t border-border p-3"
          >
            <TabsList>
              {tabs.map((x) => (
                <TabsTrigger
                  key={x.k}
                  value={x.k}
                  className="review-short:max-[800px]:px-1 review-short:max-[800px]:text-xs"
                  // after a click the arrow keys go back to stepping through the moves
                  onClick={(e) => e.detail > 0 && e.currentTarget.blur()}
                >
                  {x.label}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="book" className="mt-2 h-56 flex-none overflow-y-auto">
              {pitsHere.length > 0 && (
                <button className={cn(ROW, 'text-warn')} onClick={() => setTab('pitfalls')}>
                  <span className="self-center">
                    <Icon name="warn" size="sm" />
                  </span>
                  <span className="min-w-0 flex-1">
                    Common {pitsHere.length === 1 ? 'mistake' : 'mistakes'} here:{' '}
                    {pitsHere.map((p) => `${formatSans([p.san], node.ply)} (${p.share}%)`).join(', ')}
                  </span>
                </button>
              )}
              {!next ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">No book moves: this position is out of book.</p>
              ) : next.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">
                  The named lines of this opening end here. Keep exploring by moving a piece: the engine judges each
                  move.
                </p>
              ) : (
                <ul>
                  {next.map((c) => {
                    const wrong = pitsHere.find((p) => p.san === c.san);
                    const onBoard = node.children[0] && tree.nodes[node.children[0]].uci === c.uci;
                    return (
                      <li key={c.uci}>
                        <button className={cn(ROW, onBoard && 'bg-accent')} onClick={() => playBook(c)}>
                          <strong className="w-16 shrink-0 tabular-nums">{formatSans([c.san], node.ply)}</strong>
                          <span className="min-w-0 flex-1 truncate">
                            {c.ahead ? c.ahead.variation || c.ahead.name : ''}
                          </span>
                          {c.trap && (
                            <span className="text-warn" title="A named trap follows">
                              <Icon name="flame" size="sm" />
                            </span>
                          )}
                          {wrong && <ClsDot cls={wrong.cls} small />}
                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                            {shares.has(c.san) && `${shares.get(c.san)}% · `}
                            {c.size} {c.size === 1 ? 'line' : 'lines'}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>
            <TabsContent value="lines" className="mt-2 h-56 flex-none">
              <VariationsPanel book={book} sans={sans} hrefOf={(l) => lineHref(course, l, as)} />
            </TabsContent>
            <TabsContent value="pitfalls" className="mt-2 h-56 flex-none overflow-y-auto">
              <PitfallsPanel course={course} pitfalls={pitfalls} here={hereNotes} as={as} />
            </TabsContent>
            <TabsContent value="explorer" className="mt-2 h-56 flex-none overflow-y-auto">
              <ExplorerPanel
                fen={node.fen}
                sans={sans}
                enabled={ui.explorer}
                token={ui.lichessToken}
                onEnable={() => setUi({ explorer: true })}
                onMove={onBoardMove}
              />
            </TabsContent>
          </Tabs>
        </Card>
      </div>

      {b.help && <ShortcutHelp analysis onClose={() => b.setHelp(false)} />}
    </>
  );
}
