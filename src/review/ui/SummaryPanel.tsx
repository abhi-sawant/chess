import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatAccuracy } from '../methods';
import { estimateRating } from '../rating';
import { CLS_LABEL, CLS_ORDER, type Cls, type GameReview, type Phase } from '../types';
import { ClsDot } from './MoveCard';

interface Props {
  review: GameReview;
  names: { w: string; b: string };
  elos: { w?: number; b?: number };
  currentPly: number;
  /** open the moves at this ply */
  onGo: (ply: number) => void;
}

const PHASES: { key: Phase; label: string }[] = [
  { key: 'opening', label: 'Opening' },
  { key: 'middlegame', label: 'Middlegame' },
  { key: 'endgame', label: 'Endgame' },
];

const NONE = <span className="text-muted-foreground">–</span>;

function phaseMark(acc: number | null) {
  if (acc === null) return NONE;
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
    <span className="inline-flex items-center gap-1.5" title={`${acc.toFixed(1)} accuracy`}>
      <ClsDot cls={cls} /> {acc.toFixed(0)}
    </span>
  );
}

const COLS = 'grid grid-cols-[minmax(0,1fr)_minmax(0,6.5rem)_minmax(0,6.5rem)] items-center';

function Row({ label, title, w, b }: { label: ReactNode; title?: string; w: ReactNode; b: ReactNode }) {
  return (
    <div className={cn(COLS, 'min-h-8.5 text-sm')} role="row" title={title}>
      <span className="flex min-w-0 items-center gap-2 text-fg-2" role="rowheader">
        {label}
      </span>
      <span className="text-center tabular-nums" role="cell">
        {w}
      </span>
      <span className="text-center tabular-nums" role="cell">
        {b}
      </span>
    </div>
  );
}

/** The game's numbers, shown once before the moves: one table, white and black side by side. */
export default function SummaryPanel({ review, names, elos, currentPly, onGo }: Props) {
  /** next move of this class for this side after the current ply, wrapping around (chess.com) */
  const cycle = (cls: Cls, c: 'w' | 'b') => {
    const plies = review.moves.filter((m) => m.cls === cls && m.color === c).map((m) => m.ply);
    if (!plies.length) return;
    onGo(plies.find((p) => p > currentPly) ?? plies[0]);
  };
  const count = (cls: Cls, c: 'w' | 'b') => {
    const n = (c === 'w' ? review.white : review.black).counts[cls];
    if (!n) return <span className="text-muted-foreground">0</span>;
    return (
      <Button
        variant="ghost"
        className="h-8 min-w-11 font-bold text-primary"
        onClick={() => cycle(cls, c)}
        title={`Go to the next ${CLS_LABEL[cls].toLowerCase()} (${names[c]})`}
      >
        {n}
      </Button>
    );
  };
  const kinds = CLS_ORDER.concat('forced').filter((k) => review.white.counts[k] + review.black.counts[k] > 0);
  /** without a side of yours, both players go by their names */
  const mine = names.w === 'You' || names.b === 'You';
  const group = 'mt-2 border-t border-border pt-2';

  return (
    <div role="table" aria-label="Game summary">
      <div className={COLS} role="row">
        <span role="columnheader" className="text-sm text-fg-2">
          Accuracy
        </span>
        {(['w', 'b'] as const).map((c) => (
          <span key={c} role="columnheader" className="grid min-w-0 grid-cols-1 justify-items-center gap-1 px-1">
            <span className="flex max-w-full items-center gap-1.5 text-sm font-semibold" title={names[c]}>
              <i
                className="size-3 shrink-0 rounded-sm border border-draw"
                style={{ background: c === 'w' ? '#f4f4f4' : '#2b2b2b' }}
              />
              <span className="truncate">{names[c] === 'You' || !mine ? names[c] : 'Opponent'}</span>
            </span>
            <b className="text-3xl leading-tight font-bold tracking-tight tabular-nums">
              {formatAccuracy(review.method, (c === 'w' ? review.white : review.black).accuracy)}
            </b>
          </span>
        ))}
      </div>

      {kinds.length > 0 && (
        <div className={group} role="rowgroup">
          {kinds.map((k) => (
            <Row
              key={k}
              label={
                <>
                  <ClsDot cls={k} /> {CLS_LABEL[k]}
                </>
              }
              w={count(k, 'w')}
              b={count(k, 'b')}
            />
          ))}
        </div>
      )}

      {/* the lichess method gives a short game that never left the opening no phases at all */}
      {PHASES.some(({ key }) => review.phaseAccuracy[key].w !== null || review.phaseAccuracy[key].b !== null) && (
        <div className={group} role="rowgroup">
          {PHASES.map((p) => (
            <Row
              key={p.key}
              label={p.label}
              w={phaseMark(review.phaseAccuracy[p.key].w)}
              b={phaseMark(review.phaseAccuracy[p.key].b)}
            />
          ))}
        </div>
      )}

      <div className={group} role="rowgroup">
        {estimateRating(review.method, 50) !== null && (
          <Row
            label="Estimated rating"
            title="A rough estimate from this game's accuracy alone"
            w={<b>{estimateRating(review.method, review.white.accuracy)}</b>}
            b={<b>{estimateRating(review.method, review.black.accuracy)}</b>}
          />
        )}
        {(elos.w || elos.b) && <Row label="Actual rating" w={elos.w ?? NONE} b={elos.b ?? NONE} />}
        <Row label="Avg. centipawn loss" w={review.acpl.w} b={review.acpl.b} />
      </div>
    </div>
  );
}
