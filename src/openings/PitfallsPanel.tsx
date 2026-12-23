import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { pvToSan } from '../review/lines';
import LineView from '../review/ui/LineView';
import { ClsDot } from '../review/ui/MoveCard';
import Icon from '../ui/Icon';
import { games_ } from '../ui/format';
import { formatSans, type CourseInfo } from './courses';
import { pitfallUcis, type CoursePitfall, type Pitfall } from './pitfalls';
import { lineHref, pitfallHref } from './useCourses';

const PAGE = 30;
const ROW =
  'flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-sm text-foreground no-underline hover:bg-muted';

/** One common mistake of the position on the board: how often it is played, what punishes it, what to play instead. */
export function PitfallNote({
  p,
  fen,
  ply,
  orientation,
  onPlay,
}: {
  p: Pitfall;
  fen: string;
  ply: number;
  orientation: 'white' | 'black';
  /** play the mistake and its refutation up to the i-th move */
  onPlay: (ucis: string[], i: number) => void;
}) {
  const ucis = useMemo(() => pitfallUcis(p), [p]);
  const line = useMemo(() => pvToSan(fen, ucis, ucis.length), [fen, ucis]);
  return (
    <div className="grid gap-1 rounded-lg bg-muted px-3 py-2 text-sm">
      <div className="flex items-start gap-1.5">
        <span className="mt-0.5">
          <ClsDot cls={p.cls} small />
        </span>
        <span>
          <strong>{p.share}%</strong> of club players play <strong>{formatSans([p.san], ply)}</strong>, a {p.cls} (
          {p.before} to {p.after}). <strong>{p.best}</strong> is best.
        </span>
      </div>
      <LineView moves={line} orientation={orientation} onPick={(i) => onPlay(ucis, i)} />
      <span className="text-xs text-muted-foreground">
        They scored {p.score}% after it, in {games_(p.games)}.
      </span>
    </div>
  );
}

/** The Pitfalls tab: the position's own mistakes, then the opening's, most played first, then its named traps. */
export default function PitfallsPanel({
  course,
  pitfalls,
  here,
  as,
}: {
  course: CourseInfo;
  /** the side the course is studied from, when it isn't its own */
  as?: 'white' | 'black';
  pitfalls: CoursePitfall[];
  /** notes on the position on the board */
  here: ReactNode;
}) {
  const [shown, setShown] = useState(PAGE);
  const heading = 'px-2 pt-2 pb-1 text-xs font-semibold text-muted-foreground';
  return (
    <>
      {here}
      {pitfalls.length > 0 && (
        <>
          <h2 className={heading}>Common mistakes in this opening, most played first</h2>
          <ul>
            {pitfalls.slice(0, shown).map((p) => (
              <li key={`${p.epd}|${p.san}`}>
                <Link to={pitfallHref(course, p, as)} className={ROW} title={formatSans([...p.path, p.san])}>
                  <span className="self-center">
                    <ClsDot cls={p.cls} small />
                  </span>
                  <strong className="w-18 shrink-0 tabular-nums">{formatSans([p.san], p.path.length)}</strong>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                    after {formatSans(p.path.slice(-3), Math.max(0, p.path.length - 3))}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{p.share}% play it</span>
                </Link>
              </li>
            ))}
          </ul>
          {pitfalls.length > shown && (
            <Button variant="link" className="px-2" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({pitfalls.length - shown} left)
            </Button>
          )}
        </>
      )}
      {course.traps.length > 0 && (
        <>
          <h2 className={heading}>Named traps</h2>
          <ul>
            {course.traps.map((l) => (
              <li key={l.name + l.sans.join()}>
                <Link to={lineHref(course, l, as)} className={ROW}>
                  <span className="text-warn">
                    <Icon name="flame" size="sm" />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{l.variation}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{Math.ceil(l.sans.length / 2)} moves</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
