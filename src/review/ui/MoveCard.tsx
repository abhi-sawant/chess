import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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

export function ClsDot({ cls }: { cls: Cls }) {
  const s = CLS_STYLE[cls];
  return (
    <span className="cls-dot" style={{ background: s.color }} title={CLS_LABEL[cls]}>
      {s.glyph}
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
        <p className="move-explain">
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
    <Card className="movecard">
      <p className="move-explain">
        <ClsDot cls={m.cls} /> <strong>{moveName}</strong> is {article(CLS_LABEL[m.cls])} move
        <span className="text-xs text-muted-foreground"> · {formatScore(m.scoreAfter)}</span>
      </p>
      <ul className="coach">
        {data.explain.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
      {ERRORS.has(m.cls) && (
        <p className="text-sm text-muted-foreground">
          Win chance {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}% ({m.loss.toFixed(0)}% lost)
        </p>
      )}

      {notBest && (
        <div className="bestline">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <span>
              <span className="cls-dot" style={{ background: CLS_STYLE.best.color }}>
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
          <div className="lineblock">
            <LineView
              moves={data.best}
              orientation={orientation}
              onPick={(i) => onLine(parentId, m.bestPv.slice(0, i + 1))}
            />
          </div>
        </div>
      )}

      {data.after.length > 0 && (
        <div className="bestline">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <span className="text-xs text-muted-foreground">
              {notBest ? `After ${m.san}, the engine expects` : 'Engine continuation'}
            </span>
            <Button variant="outline" onClick={() => onPlayThrough(gameNodeId(m.ply), m.playedPv.slice(1))}>
              ▶ Play line
            </Button>
          </div>
          <div className="lineblock">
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
            <div className="alts">
              {data.alts.map((a, k) => (
                <div key={k} className="altrow">
                  <span className={`evalchip ${(a.score.mate ?? a.score.cp ?? 0) >= 0 ? 'w' : 'b'}`}>
                    {formatScore(a.score)}
                  </span>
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
