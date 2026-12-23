import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { cn } from '@/lib/utils';
import { useMemo, useState } from 'react';
import Icon from '../../ui/Icon';
import { CLS_STYLE } from '../clsStyle';
import { explainMove } from '../explain';
import { pvToSan } from '../lines';
import { gameNodeId } from '../tree';
import { CLS_LABEL, ERROR_CLS, type Cls, type MoveReview } from '../types';
import { formatScore, moveScoreText } from '../winProbability';
import LineView from './LineView';

interface Props {
  /** the game move on the board, or the one the explored variation left; undefined at the start */
  move?: MoveReview;
  /** the time the move took and the time left, in words */
  clock?: string;
  /** plies of the key moments, in order */
  keyPlies: number[];
  openingName: string;
  /** the colour the user played, so the text says whose mistake it was; absent when neither player is the user */
  you?: 'w' | 'b';
  /** key moments of the user's own moves only; undefined when neither player is the user, and there is no choice */
  mine?: boolean;
  onMine: (mine: boolean) => void;
  orientation: 'white' | 'black';
  /** add `ucis` after `parentId` and go to the i-th one */
  onLine: (parentId: string, ucis: string[], i: number) => void;
  /** add the line and step through it automatically */
  onPlayThrough: (parentId: string, ucis: string[]) => void;
  onRetry: (ply: number) => void;
  prevKey?: number;
  nextKey?: number;
  onGo: (ply: number) => void;
  onClose: () => void;
}

export function ClsDot({ cls, small = false }: { cls: Cls; small?: boolean }) {
  // lichess leaves most moves without a verdict: nothing to show
  if (cls === 'none') return null;
  const s = CLS_STYLE[cls];
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full px-0.5 align-middle font-extrabold text-white',
        small ? 'h-4 min-w-4 text-[9px]' : 'h-4.5 min-w-4.5 text-xs',
      )}
      style={{ background: s.color }}
      title={CLS_LABEL[cls]}
    >
      {s.glyph}
    </span>
  );
}

/** The white-/black-advantage evaluation chip next to an engine line. */
function EvalChip({ score }: { score: { cp?: number; mate?: number } }) {
  const white = (score.mate ?? score.cp ?? 0) >= 0;
  return (
    <span
      className={cn(
        'min-w-13 shrink-0 rounded-sm border px-1.5 py-px text-center text-xs font-bold tabular-nums',
        white
          ? 'border-neutral-300 bg-neutral-100 text-neutral-900'
          : 'border-neutral-900 bg-neutral-900 text-neutral-100',
      )}
    >
      {formatScore(score)}
    </span>
  );
}

/** "a blunder", "an inaccuracy", "the best move", "a great move" */
function verdict(cls: Cls): string {
  const s = CLS_LABEL[cls].toLowerCase();
  if (cls === 'best') return 'the best move';
  return `${/^[aeiou]/.test(s) ? 'an' : 'a'} ${s}${ERROR_CLS.has(cls) ? '' : ' move'}`;
}

/** What happened at the move on the board and what was better, with steps to the previous and next key moment. */
export default function MoveCard({
  move: m,
  clock,
  keyPlies,
  openingName,
  you,
  mine,
  onMine,
  orientation,
  onLine,
  onPlayThrough,
  onRetry,
  prevKey,
  nextKey,
  onGo,
  onClose,
}: Props) {
  const [more, setMore] = useState(false);

  const data = useMemo(() => {
    if (!m) return null;
    return {
      explain: explainMove(m, { openingName, you }),
      best: pvToSan(m.fenBefore, m.bestPv),
      after: pvToSan(m.fenAfter, m.playedPv.slice(1)),
      alts: m.alternatives.map((a) => ({ ...a, line: pvToSan(m.fenBefore, a.pv) })),
    };
  }, [m, openingName, you]);

  const at = m ? keyPlies.indexOf(m.ply) : -1;
  const parentId = m ? gameNodeId(m.ply - 1) : '';
  const notBest = !!m && !!data && m.bestUci !== undefined && m.bestUci !== m.uci && data.best.length > 0;

  return (
    <section className="px-4 py-3" aria-label="Key moments">
      <div className="flex items-center gap-1">
        <h2 className="m-0 mr-auto">
          {at >= 0 ? `Key moment ${at + 1} of ${keyPlies.length}` : `Key moments (${keyPlies.length})`}
        </h2>
        <Button
          variant="outline"
          size="icon-sm"
          onClick={() => prevKey !== undefined && onGo(prevKey)}
          disabled={prevKey === undefined}
          aria-label="Previous key moment"
          title="Previous key moment (P)"
        >
          <Icon name="prev" />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          onClick={() => nextKey !== undefined && onGo(nextKey)}
          disabled={nextKey === undefined}
          aria-label="Next key moment"
          title="Next key moment (N)"
        >
          <Icon name="next" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close key moments" title="Close (Esc)">
          <Icon name="x" />
        </Button>
      </div>
      {mine !== undefined && (
        <ButtonGroup aria-label="Whose key moments" className="mb-2">
          <ButtonGroupItem active={mine} onClick={() => onMine(true)}>
            Mine
          </ButtonGroupItem>
          <ButtonGroupItem active={!mine} onClick={() => onMine(false)}>
            Both
          </ButtonGroupItem>
        </ButtonGroup>
      )}

      {m && data ? (
        <>
          <p className="mt-2 text-base">
            <ClsDot cls={m.cls} />{' '}
            <strong>
              {Math.ceil(m.ply / 2)}
              {m.color === 'w' ? '.' : '...'} {m.san}
            </strong>
            {m.cls !== 'none' && ` is ${verdict(m.cls)}`}
            <span className="text-xs text-muted-foreground"> · {moveScoreText(m)}</span>
          </p>
          {clock && <p className="text-sm text-muted-foreground">{clock}</p>}
          <ul className="my-1.5 list-disc pl-4.5 text-sm">
            {data.explain.map((t, i) => (
              <li key={i} className="my-0.5">
                {t}
              </li>
            ))}
            {ERROR_CLS.has(m.cls) && !data.explain.some((t) => t.includes('%')) && (
              <li className="my-0.5">
                Win chance {Math.round(m.winBefore)}% → {Math.round(m.winAfter)}%
              </li>
            )}
          </ul>

          {notBest && (
            <div className="mt-2 rounded-xl bg-muted px-3 py-2">
              <span className="text-sm">
                <ClsDot cls="best" /> Best was <strong>{data.best[0].san}</strong>
                {m.bestScore && <span className="text-xs text-muted-foreground"> · {formatScore(m.bestScore)}</span>}
              </span>
              <div className="mt-1 leading-relaxed">
                <LineView moves={data.best} orientation={orientation} onPick={(i) => onLine(parentId, m.bestPv, i)} />
              </div>
            </div>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {notBest && (
              <Button variant="outline" size="sm" onClick={() => onPlayThrough(parentId, m.bestPv)}>
                <Icon name="play" />
                Play line
              </Button>
            )}
            {ERROR_CLS.has(m.cls) && (
              <Button variant="outline" size="sm" onClick={() => onRetry(m.ply)}>
                <Icon name="retry" />
                Retry this move
              </Button>
            )}
            {(data.alts.length > 1 || data.after.length > 0) && (
              <Button variant="ghost" size="sm" onClick={() => setMore((s) => !s)} aria-expanded={more}>
                {more ? 'Hide engine lines' : 'More engine lines'}
              </Button>
            )}
          </div>

          {more && (
            <div className="mt-2 grid gap-2">
              {data.after.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">After {m.san}, the engine expects</p>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onPlayThrough(gameNodeId(m.ply), m.playedPv.slice(1))}
                    >
                      <Icon name="play" />
                      Play line
                    </Button>
                  </div>
                  <LineView
                    moves={data.after}
                    orientation={orientation}
                    onPick={(i) => onLine(gameNodeId(m.ply), m.playedPv.slice(1), i)}
                  />
                </div>
              )}
              {data.alts.length > 1 && <p className="text-xs text-muted-foreground">Top moves in this position</p>}
              {data.alts.length > 1 &&
                data.alts.map((a, k) => (
                  <div key={k} className="flex items-baseline gap-2">
                    <EvalChip score={a.score} />
                    <LineView
                      moves={a.line}
                      max={14}
                      orientation={orientation}
                      onPick={(i) => onLine(parentId, a.pv.slice(0, 14), i)}
                    />
                    {a.uci === m.uci && <Badge variant="tag">played</Badge>}
                  </div>
                ))}
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">Step to a move, or jump to the next key moment.</p>
      )}
    </section>
  );
}
