import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db, type Shape } from '../db/schema';
import { loadPrefs } from '../engine/prefs';
import { openingAt } from '../openings/detectOpening';
import {
  bookPositions,
  bookLine,
  bookOf,
  courseFamily,
  epdOf,
  formatSans,
  hasTrap,
  nameAhead,
  namedAt,
  nodeAt,
  openingData,
  puzzleTag,
  slugify,
  type BookNode,
  type CourseInfo,
  type OpeningLine,
} from '../openings/courses';
import { familyOf } from '../openings/detectOpening';
import PitfallsPanel, { PitfallNote } from '../openings/PitfallsPanel';
import { coursePitfalls, pitfallsAt, pitfallUcis, playedPitfall, sharesAt, type Pitfall } from '../openings/pitfalls';
import { drillId } from '../openings/drill';
import Practice from '../openings/Practice';
import { drillHref, lineHref, useCourses } from '../openings/useCourses';
import { usePuzzleMeta } from '../puzzles/ui/hooks';
import { addLine, addMove, fromMoves, gameNodeId, type MoveTree, type TreeNode } from '../review/tree';
import { useUiPrefs } from '../review/uiPrefs';
import { useTreeBoard } from '../review/useTreeBoard';
import { ClsDot } from '../review/ui/MoveCard';
import ExplorerPanel from '../review/ui/ExplorerPanel';
import ShortcutHelp from '../review/ui/ShortcutHelp';
import TreeBoard, { TreeMoves } from '../review/ui/TreeBoard';
import { TREE_BOARD_CARD, TREE_GRID, TREE_HEADER, TREE_PANEL_CARD, TREE_TITLE } from '../review/ui/treeLayout';
import Icon from '../ui/Icon';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/page-header';
import { cn } from '@/lib/utils';

/**
 * /openings/learn/:slug?m=<SAN moves joined by _>&ply=N — one opening family in the trainer. The book line (`m`,
 * extended along the course's main line) is loaded as the locked line of the move list; moving a piece explores a
 * variation, judged by the engine like on the analysis board. `ply` is the position it opens at; `pit` is a common
 * mistake made there, opened with its refutation.
 */
export default function OpeningCourse() {
  const { slug = '' } = useParams();
  const [params] = useSearchParams();
  const courses = useCourses();
  if (!courses)
    return (
      <div className={TREE_GRID}>
        <Skeleton className="aspect-square w-full rounded-xl review-wide:row-span-2" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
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
  const m = params.get('m') ?? '';
  if (params.get('practice') === '1') return <PracticeLine key={`${slug}|${m}`} course={course} moves={m} />;
  const pit = params.get('pit') ?? '';
  return (
    <CourseBoard key={`${slug}|${m}|${pit}`} course={course} moves={m} ply={Number(params.get('ply')) || 0} pit={pit} />
  );
}

/** ?practice=1: the line of `m` (extended to the end of the book) in practice mode. */
function PracticeLine({ course, moves }: { course: CourseInfo; moves: string }) {
  const navigate = useNavigate();
  const book = bookOf(course);
  const [line] = useState(() => bookLine(book, moves, course.root));
  const name = namedAt(book, line)?.name ?? course.family;
  // a line practised before opens on the side it was practised from (null: never practised)
  const card = useLiveQuery(
    async () => (await db.openingDrills.get(drillId(course.slug, line))) ?? null,
    [course.slug, line],
  );
  if (card === undefined) return null;
  return (
    <Practice
      course={course}
      sans={line}
      name={name}
      startSide={card?.side ?? course.side}
      onExit={() => void navigate(lineHref(course, { sans: line }), { replace: true })}
    />
  );
}

/** The book line as a tree of locked moves, each named where a new named line is reached. */
function courseTree(book: BookNode, sans: string[]): MoveTree {
  const tree = fromMoves(sans);
  let at: BookNode | undefined = book;
  let last = '';
  sans.forEach((san, i) => {
    at = at?.children.find((c) => c.san === san);
    const line = at?.line;
    // a later position named after the family alone ("Sicilian Defense" again after 3.d4) says nothing new
    if (!line || line.name === last || (last && !line.variation)) return;
    last = line.name;
    const id = gameNodeId(i + 1);
    tree.nodes[id] = { ...tree.nodes[id], comment: line.variation || line.name };
  });
  return tree;
}

/** Every named line in book order: the main line first, then each branch. */
function linesInOrder(book: BookNode): { line: OpeningLine; depth: number }[] {
  const out: { line: OpeningLine; depth: number }[] = [];
  const walk = (n: BookNode, depth: number) => {
    if (n.line) out.push({ line: n.line, depth });
    n.children.forEach((c, i) => walk(c, depth + (i > 0 ? 1 : 0)));
  };
  walk(book, 0);
  return out;
}

type Tab = 'book' | 'lines' | 'pitfalls' | 'explorer';

interface CourseState {
  tree: MoveTree;
  nodeId: string;
  shapes: Record<string, Shape[]>;
}

const ROW =
  'flex w-full cursor-pointer items-baseline gap-2 rounded-md border-0 bg-transparent px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted';

/** The page's first state: the line at `ply`, or on the mistake `pit` made there with its refutation added. */
function openAt(book: BookNode, line: string[], ply: number, pit: string): CourseState {
  const tree = courseTree(book, line);
  const nodeId = gameNodeId(Math.min(Math.max(ply, 0), line.length));
  const p = pit && pitfallsAt(openingData(), epdOf(tree.nodes[nodeId].fen)).find((x) => x.san === pit);
  if (!p) return { tree, nodeId, shapes: {} };
  const r = addLine(tree, nodeId, pitfallUcis(p));
  return { tree: r.tree, nodeId: r.ids[0] ?? nodeId, shapes: {} };
}

function CourseBoard({ course, moves, ply, pit }: { course: CourseInfo; moves: string; ply: number; pit: string }) {
  const navigate = useNavigate();
  const [prefs] = useState(loadPrefs);
  const [ui, setUi] = useUiPrefs();
  const meta = usePuzzleMeta();
  const book = bookOf(course);
  const positions = useMemo(() => bookPositions(book), [book]);
  const ordered = useMemo(() => linesInOrder(book), [book]);
  const [line] = useState(() => bookLine(book, moves, course.root));
  const [state, setState] = useState<CourseState>(() => openAt(book, line, ply, pit));
  const { tree, nodeId, shapes } = state;
  const node = tree.nodes[nodeId];
  const [orientation, setOrientation] = useState<'white' | 'black'>(course.side);
  const [tab, setTab] = useState<Tab>(pit ? 'pitfalls' : 'book');
  const [filter, setFilter] = useState('');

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
  const bookPath = positions.get(epdOf(node.fen));
  const here = bookPath && nodeAt(book, bookPath);
  const named = bookPath && namedAt(book, bookPath);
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

  /** a book move: in the tree already, step to it; otherwise the book line becomes the one through it */
  const playBook = (child: BookNode) => {
    const there = node.children.find((id) => tree.nodes[id].uci === child.uci);
    if (there) return select(there);
    const to = [...(bookPath ?? []), child.san];
    void navigate(lineHref(course, { sans: to }));
  };

  const due = useLiveQuery(async () => {
    const now = new Date().toISOString();
    const list = await db.openingDrills
      .where('slug')
      .equals(course.slug)
      .filter((d) => d.due <= now)
      .toArray();
    return list.length ? { count: list.length, first: list[0] } : null;
  }, [course.slug]);
  const tag = puzzleTag(course.family);
  const hasPuzzles = !!meta?.families.some((i) => meta.openings[i] === tag);
  const needle = filter.trim().toLowerCase();
  const onLine = (l: OpeningLine) => l.sans.length <= line.length && l.sans.every((s, i) => line[i] === s);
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
      onPlay={(ucis, i) =>
        setState((s) => {
          const r = addLine(s.tree, from.id, ucis);
          return { ...s, tree: r.tree, nodeId: r.ids[i] ?? s.nodeId };
        })
      }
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
          <div className="flex w-full min-w-0 items-center gap-2">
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
            onClick={() => void navigate(`${lineHref(course, { sans: line })}&practice=1`)}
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
          {hasPuzzles && (
            <Button
              asChild
              variant="outline"
              size="icon"
              aria-label="Tactics: puzzles from games in this opening"
              title="Tactics: puzzles from games in this opening"
            >
              <Link to={`/puzzles/train/opening:${tag}`}>
                <Icon name="puzzle" />
              </Link>
            </Button>
          )}
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={status}>
            {status}
          </p>
        </header>

        <Card className={TREE_BOARD_CARD}>
          <TreeBoard
            b={b}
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
          <TreeMoves<CourseState> b={b} ui={ui} orientation={orientation} update={setState} marks={marks} />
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
              {!here ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">No book moves: this position is out of book.</p>
              ) : here.children.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">
                  The named lines of this opening end here. Keep exploring by moving a piece: the engine judges each
                  move.
                </p>
              ) : (
                <ul>
                  {here.children.map((c) => {
                    const ahead = nameAhead(c);
                    const wrong = pitsHere.find((p) => p.san === c.san);
                    const next = node.children[0] && tree.nodes[node.children[0]].uci === c.uci;
                    return (
                      <li key={c.uci}>
                        <button className={cn(ROW, next && 'bg-accent')} onClick={() => playBook(c)}>
                          <strong className="w-16 shrink-0 tabular-nums">
                            {formatSans([c.san], bookPath?.length ?? 0)}
                          </strong>
                          <span className="min-w-0 flex-1 truncate">{ahead ? ahead.variation || ahead.name : ''}</span>
                          {hasTrap(c) && (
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
            <TabsContent value="lines" className="mt-2 h-56 flex-none overflow-y-auto">
              <Input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter variations"
                aria-label="Filter variations"
                className="mb-1"
              />
              <ul>
                {ordered
                  .filter(({ line: l }) => !needle || l.name.toLowerCase().includes(needle))
                  .map(({ line: l, depth }) => (
                    <li key={l.name + l.sans.join()}>
                      <Link
                        to={lineHref(course, l)}
                        className={cn(ROW, 'no-underline', onLine(l) && 'font-semibold')}
                        style={needle ? undefined : { paddingLeft: `${0.5 + Math.min(depth, 6) * 0.75}rem` }}
                      >
                        <span className="min-w-0 flex-1 truncate">{l.variation || l.name}</span>
                        <span className="shrink-0 text-xs font-normal text-muted-foreground">{l.eco}</span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </TabsContent>
            <TabsContent value="pitfalls" className="mt-2 h-56 flex-none overflow-y-auto">
              <PitfallsPanel course={course} pitfalls={pitfalls} here={hereNotes} />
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
