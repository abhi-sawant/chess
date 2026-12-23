import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Chess } from 'chess.js';
import { useEffect, useState } from 'react';
import { fetchTablebase, pieceCount, REMOTE_SETTLE_MS, type TablebaseResult, type TbCategory } from '../explorer';

interface Props {
  fen: string;
  enabled: boolean;
  onEnable: () => void;
  onMove: (uci: string) => void;
}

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

/** Perfect play for seven pieces or fewer, from lichess. Renders nothing while more pieces are on the board. */
export default function TablebasePanel({ fen, enabled, onEnable, onMove }: Props) {
  const [tb, setTb] = useState<{ fen: string; data?: TablebaseResult; error?: string } | null>(null);
  const [tries, setTries] = useState(0);
  const eligible = pieceCount(fen) <= 7;
  useEffect(() => {
    if (!enabled || !eligible) {
      setTb(null);
      return;
    }
    const ctrl = new AbortController();
    setTb({ fen });
    const wait = setTimeout(() => {
      fetchTablebase(fen, ctrl.signal).then(
        (data) => {
          if (!ctrl.signal.aborted) setTb({ fen, data });
        },
        (e: Error) => {
          if (!ctrl.signal.aborted) setTb({ fen, error: e.message });
        },
      );
    }, REMOTE_SETTLE_MS);
    return () => {
      clearTimeout(wait);
      ctrl.abort();
    };
  }, [fen, enabled, eligible, tries]);

  const playSan = (san: string) => {
    try {
      const m = new Chess(fen).move(san);
      onMove(m.from + m.to + (m.promotion ?? ''));
    } catch {
      /* not legal here */
    }
  };

  if (!eligible) return null;
  return (
    <section className="mb-3 border-b border-border pb-3" aria-label="Endgame tablebase">
      <h2 className="m-0">Endgame tablebase</h2>
      {!enabled && (
        <p className="text-sm text-muted-foreground">
          7 pieces or fewer: perfect play is known.{' '}
          <Button variant="link" onClick={onEnable}>
            Look it up on lichess
          </Button>{' '}
          (sends only this position).
        </p>
      )}
      {tb?.error && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2.5" role="alert">
          <p className="text-sm text-destructive">{tb.error}</p>
          <Button variant="outline" size="sm" onClick={() => setTries((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}
      {enabled && tb && !tb.data && !tb.error && <p className="text-sm text-muted-foreground">Looking up…</p>}
      {tb?.data && (
        <>
          <p>
            <strong>{TB_LABEL[tb.data.category]}</strong>
            {tb.data.dtm != null && (
              <span className="text-xs text-muted-foreground"> · mate in {Math.ceil(Math.abs(tb.data.dtm) / 2)}</span>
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
                    cat.includes('win') && '[&>span]:text-ok',
                    !cat.includes('win') && cat.includes('loss') && '[&>span]:text-destructive',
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
    </section>
  );
}
