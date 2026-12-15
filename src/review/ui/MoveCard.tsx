import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';
import { CLS_STYLE } from '../clsStyle';
import { explainMove } from '../explain';
import { pvToSan } from '../lines';
import { gameNodeId, type TreeNode } from '../tree';
import { CLS_LABEL, type Cls, type GameReview } from '../types';
import { formatScore } from '../winProbability';
import LineView from './LineView';

const ERRORS = new Set<Cls>(['inaccuracy', 'mistake', 'miss', 'blunder']);

interface Props {
  node: TreeNode;
  review: GameReview;
  openingName: string;
  orientation: 'white' | 'black';
  /** add `ucis` after `parentId` and jump to the last one */
  onLine: (parentId: string, ucis: string[]) => void;
  /** add the line and step through it automatically */
  onPlayThrough: (parentId: string, ucis: string[]) => void;
  onRetry?: (ply: number) => void;
  canRetry: (ply: number) => boolean;
  onMainline: () => void;
  prevKey?: number;
  nextKey?: number;
  onGo: (ply: number) => void;
}

const DOT =
  'inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-0.75 align-middle text-xs font-extrabold text-white';

export function ClsDot({ cls }: { cls: Cls }) {
  const s = CLS_STYLE[cls];
  return (
    <span className={DOT} style={{ background: s.color }} title={CLS_LABEL[cls]}>
      {s.glyph}
    </span>
  );
}

/** The white-/black-advantage evaluation chip next to an engine line. */
export function EvalChip({ score, className }: { score: { cp?: number; mate?: number }; className?: string }) {
  const white = (score.mate ?? score.cp ?? 0) >= 0;
  return (
    <span
      className={cn(
        'min-w-13 shrink-0 rounded-sm border px-1.5 py-px text-center text-xs font-bold tabular-nums',
        white
          ? 'border-neutral-300 bg-neutral-100 text-neutral-900'
          : 'border-neutral-900 bg-neutral-900 text-neutral-100',
        className,
      )}
    >
      {formatScore(score)}
    </span>
  );
}

const article = (s: string) => `${/^[AEIOU]/i.test(s) ? 'an' : 'a'} ${s.toLowerCase()}`;

export default function MoveCard({
  node,
  review,
  openingName,
  orientation,
  onLine,
  onPlayThrough,
  onRetry,
  canRetry,
  onMainline,
  prevKey,
  nextKey,
  onGo,
}: Props) {
  const [showAlts, setShowAlts] = useState(false);
  const m = node.game && node.ply > 0 ? review.moves[node.ply - 1] : undefined;

  const data = useMemo(() => {
    if (!m) return null;
    return {
      explain: explainMove(m, { openingName }),
      best: pvToSan(m.fenBefore, m.bestPv),
      after: pvToSan(m.fenAfter, m.playedPv.slice(1)),
      alts: m.alternatives.map((a) => ({ ...a, line: pvToSan(m.fenBefore, a.pv) })),
    };
  }, [m, openingName]);

  const nav = (
    <div className="flex flex-wrap items-center gap-2.5 mt-2.5">
      <Button variant="outline" onClick={() => prevKey !== undefined && onGo(prevKey)} disabled={prevKey === undefined}>
        ◀ Key moment
      </Button>
      <Button variant="outline" onClick={() => nextKey !== undefined && onGo(nextKey)} disabled={nextKey === undefined}>
        Key moment ▶
      </Button>
    </div>
  );

  if (!node.game) {
    return (
      <Card>
        <p className="text-base">
          <strong>Exploring a variation</strong>
        </p>
        <p className="text-sm text-muted-foreground">
          Move pieces on the board to keep exploring. Turn on the engine (L) for live evaluation of this position.
        </p>
        <div className="flex flex-wrap items-center gap-2.5 mt-2">
          <Button variant="outline" onClick={onMainline}>
            ↩ Back to game
          </Button>
        </div>
      </Card>
    );
  }
  if (!m || !data) {
    return (
      <Card>
        <p className="text-sm text-muted-foreground">
          Start position. Use ← → or the mouse wheel on the board to step through the game. Press ? for all shortcuts.
        </p>
        {nav}
      </Card>
    );
  }

  const moveName = `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`;
  const notBest = m.bestUci !== undefined && m.bestUci !== m.uci && data.best.length > 0;
  const parentId = gameNodeId(m.ply - 1);

  return (
    <Card>
      <p className="text-base">
        <ClsDot cls={m.cls} /> <strong>{moveName}</strong> is {article(CLS_LABEL[m.cls])} move
        <span className="text-xs text-muted-foreground"> · {formatScore(m.scoreAfter)}</span>
      </p>
      <ul className="my-1.5 pl-4.5">
        {data.explain.map((t, i) => (
          <li key={i} className="my-0.75">
            {t}
          </li>
        ))}
      </ul>
      {ERRORS.has(m.cls) && (
        <p className="text-sm text-muted-foreground">
          Win chance {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}% ({m.loss.toFixed(0)}% lost)
        </p>
      )}

      {notBest && (
        <div className="mt-3 rounded-xl border border-border bg-muted px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <span>
              <span className={DOT} style={{ background: CLS_STYLE.best.color }}>
                ★
              </span>{' '}
              Best was <strong>{data.best[0].san}</strong>
              {m.bestScore && <span className="text-xs text-muted-foreground"> · {formatScore(m.bestScore)}</span>}
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                onClick={() => onLine(parentId, m.bestPv.slice(0, 1))}
                title="Show the best move on the board"
              >
                Show
              </Button>
              <Button
                variant="outline"
                onClick={() => onPlayThrough(parentId, m.bestPv)}
                title="Play through the whole engine line"
              >
                ▶ Play line
              </Button>
            </span>
          </div>
          <div className="mt-1.5 leading-[1.9]">
            <LineView
              moves={data.best}
              orientation={orientation}
              onPick={(i) => onLine(parentId, m.bestPv.slice(0, i + 1))}
            />
          </div>
        </div>
      )}

      {data.after.length > 0 && (
        <div className="mt-3 rounded-xl border border-border bg-muted px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <span className="text-xs text-muted-foreground">
              {notBest ? `After ${m.san}, the engine expects` : 'Engine continuation'}
            </span>
            <Button variant="outline" onClick={() => onPlayThrough(gameNodeId(m.ply), m.playedPv.slice(1))}>
              ▶ Play line
            </Button>
          </div>
          <div className="mt-1.5 leading-[1.9]">
            <LineView
              moves={data.after}
              orientation={orientation}
              onPick={(i) => onLine(gameNodeId(m.ply), m.playedPv.slice(1, i + 2))}
            />
          </div>
        </div>
      )}

      {data.alts.length > 1 && (
        <div className="mt-2">
          <Button variant="link" onClick={() => setShowAlts((s) => !s)}>
            {showAlts ? 'Hide' : 'Show'} top engine lines ({data.alts.length})
          </Button>
          {showAlts && (
            <div className="mt-1.5 grid gap-1">
              {data.alts.map((a, k) => (
                <div key={k} className="flex items-baseline gap-2 border-t border-border py-1.25">
                  <EvalChip score={a.score} />
                  <LineView
                    moves={a.line}
                    max={14}
                    orientation={orientation}
                    onPick={(i) => onLine(parentId, a.pv.slice(0, i + 1))}
                  />
                  {a.uci === m.uci && <Badge variant="tag">played</Badge>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 mt-2.5">
        {onRetry && canRetry(m.ply) && (
          <Button variant="outline" onClick={() => onRetry(m.ply)}>
            ↻ Retry this move
          </Button>
        )}
      </div>
      {nav}
    </Card>
  );
}
