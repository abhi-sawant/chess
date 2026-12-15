import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { phaseAccuracy, type Phase, type Phases } from '../phases';
import { acpl, estimateRating } from '../rating';
import { CLS_LABEL, CLS_ORDER, type Cls, type GameReview } from '../types';
import { ClsDot } from './MoveCard';

interface Props {
  review: GameReview;
  names: { w: string; b: string };
  elos: { w?: number; b?: number };
  phases: Phases;
  currentPly: number;
  onGo: (ply: number) => void;
}

const PHASES: { key: Phase; label: string }[] = [
  { key: 'opening', label: 'Opening' },
  { key: 'middlegame', label: 'Middlegame' },
  { key: 'endgame', label: 'Endgame' },
];

function phaseMark(acc: number | null) {
  if (acc === null) return <span className="text-xs text-muted-foreground">–</span>;
  const cls =
    acc >= 90
      ? 'great'
      : acc >= 80
        ? 'best'
        : acc >= 70
          ? 'good'
          : acc >= 55
            ? 'inaccuracy'
            : acc >= 40
              ? 'mistake'
              : 'blunder';
  return (
    <span title={`${acc.toFixed(1)} accuracy`}>
      <ClsDot cls={cls} /> {acc.toFixed(0)}
    </span>
  );
}

const swatch = (c: 'w' | 'b') => (
  <i
    className="inline-block size-3 shrink-0 rounded-sm border border-border align-[-1px]"
    style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }}
  />
);

/** The side column is narrow on phones and between 761 and 1100px: the comparison table replaces the player blocks. */
const ROW_CELLS =
  '[&>:not(:first-child)]:justify-self-center [&>:not(:first-child)]:text-center [&>:not(:first-child)]:tabular-nums';
const SROW = cn(
  'grid min-h-8.5 grid-cols-[minmax(0,1fr)_96px_96px] items-center border-t border-border text-sm',
  ROW_CELLS,
);
const CROW =
  'grid min-h-7 grid-cols-[minmax(0,1fr)_30px_30px] items-center text-sm tabular-nums [&>:not(:first-child)]:justify-self-center';
const SLBL = 'text-sm text-fg-2';
const CNAME = 'flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap';
const META = 'text-xs text-muted-foreground tabular-nums [&_b]:font-semibold [&_b]:text-foreground';
const ZERO = <span className="text-xs text-muted-foreground">0</span>;

function CountBtn({ compare, ...props }: React.ComponentProps<typeof Button> & { compare?: boolean }) {
  return (
    <Button
      variant="link"
      {...props}
      className={cn(
        'font-bold data-[variant=link]:text-sm',
        compare && 'min-h-8.5 min-w-11 data-[variant=link]:inline-flex',
      )}
    />
  );
}

/** Compact game summary: both players' accuracy side by side, then classification counts in two columns. */
export default function SummaryPanel({ review, names, elos, phases, currentPly, onGo }: Props) {
  const sides = (['w', 'b'] as const).map((c) => {
    const s = c === 'w' ? review.white : review.black;
    return { c, s, rating: estimateRating(s.accuracy), acpl: acpl(review, c) };
  });

  /** next move of this class for this side after the current ply, wrapping around (chess.com) */
  const cycle = (cls: Cls, c: 'w' | 'b') => {
    const plies = review.moves.filter((m) => m.cls === cls && m.color === c).map((m) => m.ply);
    if (!plies.length) return;
    onGo(plies.find((p) => p > currentPly) ?? plies[0]);
  };

  const kinds = CLS_ORDER.concat('forced').filter((k) => review.white.counts[k] + review.black.counts[k] > 0);
  const half = Math.ceil(kinds.length / 2);
  const columns = [kinds.slice(0, half), kinds.slice(half)].filter((col) => col.length);

  return (
    <Card role="region" aria-label="Game summary">
      <div
        className={cn(
          'grid grid-cols-2 gap-4',
          '[@media(max-width:640px),(min-width:761px)_and_(max-width:1100px)]:hidden',
        )}
      >
        {sides.map(({ c, s, rating, acpl: loss }) => (
          <div key={c} className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5 text-sm font-semibold">
              {swatch(c)}
              <span className="truncate">{names[c]}</span>
            </div>
            <div className="mt-1 text-3xl leading-tight font-bold tracking-tight tabular-nums">
              {s.accuracy.toFixed(1)}
            </div>
            <div className={META}>Accuracy</div>
            <div
              className={META}
              title="Game rating is a rough estimate from this game's accuracy alone; ACPL is average centipawn loss"
            >
              <b>{rating}</b> est.{elos[c] ? ` · ${elos[c]} rated` : ''} · ACPL <b>{loss}</b>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-1 text-xs">
              {PHASES.map((p) => (
                <div key={p.key}>
                  <span className="block text-xs text-muted-foreground">{p.label}</span>
                  {phaseMark(phaseAccuracy(review, phases, p.key, c))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Narrow screens: one comparison table (label, white, black) instead of two repeated player blocks. */}
      <div
        className={cn('hidden', '[@media(max-width:640px),(min-width:761px)_and_(max-width:1100px)]:block')}
        role="table"
        aria-label="Game summary comparison"
      >
        <div className={cn(SROW, 'min-h-7 border-t-0')} role="row">
          <span />
          {sides.map(({ c }) => (
            <span
              key={c}
              className="flex max-w-full min-w-0 flex-nowrap items-center justify-center gap-1.5 text-sm"
              role="columnheader"
            >
              {swatch(c)}
              <span className="min-w-0 truncate"> {names[c]}</span>
            </span>
          ))}
        </div>
        <div className={cn(SROW, 'min-h-13 border-t-0')} role="row">
          <span className={SLBL} role="rowheader">
            Accuracy
          </span>
          {sides.map(({ c, s }) => (
            <b key={c} role="cell" className="text-3xl leading-none font-bold tracking-tight">
              {s.accuracy.toFixed(1)}
            </b>
          ))}
        </div>
        <div className={SROW} role="row" title="Game rating is a rough estimate from this game's accuracy alone">
          <span className={SLBL} role="rowheader">
            Estimated rating
          </span>
          {sides.map(({ c, rating }) => (
            <span key={c} role="cell">
              {rating}
            </span>
          ))}
        </div>
        {(elos.w || elos.b) && (
          <div className={SROW} role="row">
            <span className={SLBL} role="rowheader">
              Rated
            </span>
            {sides.map(({ c }) => (
              <span key={c} role="cell">
                {elos[c] ?? '–'}
              </span>
            ))}
          </div>
        )}
        <div className={SROW} role="row" title="Average centipawn loss">
          <span className={SLBL} role="rowheader">
            Avg. centipawn loss
          </span>
          {sides.map(({ c, acpl: loss }) => (
            <span key={c} role="cell">
              {loss}
            </span>
          ))}
        </div>
        {PHASES.map((p) => (
          <div key={p.key} className={SROW} role="row">
            <span className={SLBL} role="rowheader">
              {p.label}
            </span>
            {sides.map(({ c }) => (
              <span key={c} role="cell">
                {phaseMark(phaseAccuracy(review, phases, p.key, c))}
              </span>
            ))}
          </div>
        ))}
        {kinds.length > 0 && <div className="h-2.5" aria-hidden="true" />}
        {kinds.map((k) => (
          <div key={k} className={SROW} role="row">
            <span className={cn(SLBL, CNAME, 'gap-2')} role="rowheader">
              <ClsDot cls={k} /> {CLS_LABEL[k]}
            </span>
            {sides.map(({ c, s }) => (
              <span key={c} role="cell">
                {s.counts[k] > 0 ? (
                  <CountBtn
                    compare
                    onClick={() => cycle(k, c)}
                    title={`Jump to next ${CLS_LABEL[k].toLowerCase()} (${names[c]})`}
                  >
                    {s.counts[k]}
                  </CountBtn>
                ) : (
                  ZERO
                )}
              </span>
            ))}
          </div>
        ))}
      </div>

      {columns.length > 0 && (
        <div
          className={cn(
            'mt-3.5 grid grid-cols-2 gap-x-5 border-t border-border pt-2.5',
            '[@media(max-width:640px),(min-width:761px)_and_(max-width:1100px)]:hidden',
          )}
        >
          {columns.map((col, i) => (
            <div key={i}>
              <div className={cn(CROW, 'min-h-5')} aria-hidden="true">
                <span />
                {swatch('w')}
                {swatch('b')}
              </div>
              {col.map((k) => (
                <div key={k} className={CROW}>
                  <span className={CNAME}>
                    <ClsDot cls={k} /> {CLS_LABEL[k]}
                  </span>
                  {sides.map(({ c, s }) => (
                    <span key={c}>
                      {s.counts[k] > 0 ? (
                        <CountBtn
                          onClick={() => cycle(k, c)}
                          title={`Jump to next ${CLS_LABEL[k].toLowerCase()} (${names[c]})`}
                        >
                          {s.counts[k]}
                        </CountBtn>
                      ) : (
                        ZERO
                      )}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
