import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Chess } from 'chess.js';
import { useEffect, useMemo, useState } from 'react';
import { fetchTablebase, pieceCount, type TablebaseResult, type TbCategory } from '../explorer';
import { pvToSan } from '../lines';
import type { LiveState } from '../useLiveEngine';
import { formatScore } from '../winProbability';
import LineView from './LineView';
import { EvalChip } from './MoveCard';
import { cn } from '@/lib/utils';

interface Props {
  live: LiveState;
  enabled: boolean;
  onToggle: () => void;
  multipv: number;
  onMultipv: (n: number) => void;
  threat: boolean;
  onThreat: () => void;
  /** position being shown on the board */
  fen: string;
  /** position the engine is searching (null-move FEN in threat mode) */
  searchFen: string | null;
  orientation: 'white' | 'black';
  onLine: (ucis: string[]) => void;
  tablebase: boolean;
  onEnableTablebase: () => void;
}

const fmtNodes = (n?: number) =>
  n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);

const TB_LABEL: Record<TbCategory, string> = {
  win: 'Win',
  'syzygy-win': 'Win',
  'maybe-win': 'Win?',
  'cursed-win': 'Cursed win',
  draw: 'Draw',
  'blessed-loss': 'Blessed loss',
  'maybe-loss': 'Loss?',
  'syzygy-loss': 'Loss',
  loss: 'Loss',
  unknown: 'Unknown',
};
// move categories are from the opponent's view; flip them for the mover
const FLIP: Record<TbCategory, TbCategory> = {
  win: 'loss',
  'syzygy-win': 'syzygy-loss',
  'maybe-win': 'maybe-loss',
  'cursed-win': 'blessed-loss',
  draw: 'draw',
  'blessed-loss': 'cursed-win',
  'maybe-loss': 'maybe-win',
  'syzygy-loss': 'syzygy-win',
  loss: 'win',
  unknown: 'unknown',
};

export default function EnginePanel({
  live,
  enabled,
  onToggle,
  multipv,
  onMultipv,
  threat,
  onThreat,
  fen,
  searchFen,
  orientation,
  onLine,
  tablebase,
  onEnableTablebase,
}: Props) {
  const top = live.lines[0];
  const lines = useMemo(
    () =>
      searchFen && live.fen === searchFen ? live.lines.map((l) => ({ l, moves: pvToSan(searchFen, l.pv, 16) })) : [],
    [live.lines, live.fen, searchFen],
  );

  const [tb, setTb] = useState<{ fen: string; data?: TablebaseResult; error?: string } | null>(null);
  const tbEligible = pieceCount(fen) <= 7;
  useEffect(() => {
    if (!tablebase || !tbEligible) {
      setTb(null);
      return;
    }
    const ctrl = new AbortController();
    setTb({ fen });
    fetchTablebase(fen, ctrl.signal).then(
      (data) => setTb({ fen, data }),
      (e: Error) => {
        if (!ctrl.signal.aborted) setTb({ fen, error: e.message });
      },
    );
    return () => ctrl.abort();
  }, [fen, tablebase, tbEligible]);

  const playSan = (san: string) => {
    try {
      const m = new Chess(fen).move(san);
      onLine([m.from + m.to + (m.promotion ?? '')]);
    } catch {
      /* ignore */
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2.5 justify-between">
        <label className="flex items-start gap-1.5">
          <Checkbox checked={enabled} onCheckedChange={() => onToggle()} /> <strong>Stockfish</strong>
          {enabled && top && (
            <span className="ml-2 text-xl leading-tight font-bold tracking-tight">{formatScore(top)}</span>
          )}
        </label>
        {enabled && (
          <span className="flex flex-wrap items-center gap-1.5">
            <Button
              variant={threat ? 'default' : 'outline'}
              onClick={onThreat}
              title="Show what the opponent threatens (X)"
            >
              Threat
            </Button>
            <Select value={String(multipv)} onValueChange={(v) => onMultipv(Number(v))}>
              <SelectTrigger aria-label="Engine lines">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[1, 2, 3, 4, 5].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n} line{n > 1 ? 's' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </span>
        )}
      </div>
      {enabled && (
        <p className="my-1 text-sm text-muted-foreground">
          {live.status === 'loading' && 'Starting engine…'}
          {live.status === 'error' && <span className="text-destructive">{live.error}</span>}
          {top &&
            `Depth ${top.depth}${top.seldepth ? `/${top.seldepth}` : ''}${top.nodes ? ` · ${fmtNodes(top.nodes)} nodes` : ''}${top.nps ? ` · ${fmtNodes(top.nps)}/s` : ''}`}
          {threat && (searchFen ? ' · showing opponent threat' : ' · no threat view while in check')}
        </p>
      )}
      {!enabled && (
        <p className="text-sm text-muted-foreground">
          Live analysis of the position on the board, including your own variations. Press L.
        </p>
      )}
      {live.notice && enabled && <p className="text-sm text-muted-foreground">{live.notice}</p>}
      {enabled && (
        <div className="mt-1.5 grid gap-1">
          {lines.map(({ l, moves }) => (
            <div key={l.multipv} className="flex items-baseline gap-2 border-t border-border py-1.25">
              <EvalChip score={l} className={cn(threat && 'outline-2 outline-destructive')} />
              <LineView
                moves={moves}
                max={14}
                orientation={orientation}
                onPick={(i) => {
                  if (!threat) onLine(l.pv.slice(0, i + 1));
                }}
              />
            </div>
          ))}
        </div>
      )}

      {tbEligible && (
        <div className="mt-2.5">
          <h2>Endgame tablebase</h2>
          {!tablebase && (
            <p className="text-sm text-muted-foreground">
              7 pieces or fewer: perfect play is known.{' '}
              <Button variant="link" onClick={onEnableTablebase}>
                Look it up on lichess
              </Button>{' '}
              (sends only this position).
            </p>
          )}
          {tb?.error && <p className="text-destructive">{tb.error}</p>}
          {tablebase && tb && !tb.data && !tb.error && <p className="text-sm text-muted-foreground">Looking up…</p>}
          {tb?.data && (
            <>
              <p>
                <strong>{TB_LABEL[tb.data.category]}</strong>
                {tb.data.dtm != null && (
                  <span className="text-xs text-muted-foreground">
                    {' '}
                    · mate in {Math.ceil(Math.abs(tb.data.dtm) / 2)}
                  </span>
                )}
                {tb.data.dtz != null && (
                  <span className="text-xs text-muted-foreground"> · DTZ {Math.abs(tb.data.dtz)}</span>
                )}
              </p>
              <div className="mt-1.5 grid gap-1">
                {tb.data.moves.slice(0, 12).map((mv) => {
                  const cat = FLIP[mv.category];
                  return (
                    <Button
                      key={mv.uci}
                      variant="outline"
                      className={cn(
                        'justify-between text-left',
                        cat.includes('win') && 'shadow-[inset_3px_0_0_var(--ok)]',
                        !cat.includes('win') && cat.includes('loss') && 'shadow-[inset_3px_0_0_var(--bad)]',
                      )}
                      onClick={() => playSan(mv.san)}
                    >
                      <strong>{mv.san}</strong>{' '}
                      <span className="text-xs text-muted-foreground">
                        {mv.checkmate ? 'Checkmate' : mv.stalemate ? 'Stalemate' : TB_LABEL[cat]}
                        {mv.dtm != null
                          ? ` · M${Math.ceil(Math.abs(mv.dtm) / 2)}`
                          : mv.dtz != null
                            ? ` · DTZ ${Math.abs(mv.dtz)}`
                            : ''}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  );
}
