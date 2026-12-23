import { useState } from 'react';
import { Link } from 'react-router-dom';
import UndoBar from '../review/ui/UndoBar';
import Icon from '../ui/Icon';
import { formatSans } from './courses';
import { barState, repId, type Side } from './repertoire';
import { putMoves, removeMoves, useRepertoire } from './repertoireStore';
import { Button } from '@/components/ui/button';

const SIDE = { white: 'White', black: 'Black' } as const;

/**
 * On the course and analysis boards: whether the moves that led to the position are in the repertoire of the side at
 * the bottom of the board, with the button that adds or removes them.
 */
export default function RepertoireBar({
  sans,
  side,
  onChange,
}: {
  sans: string[];
  side: Side;
  /** a page with an Undo of its own takes it away: this one goes in its place */
  onChange?: () => void;
}) {
  const chosen = useRepertoire(side);
  const [undo, setUndo] = useState<{ id: number; label: string; run: () => Promise<unknown> }>();
  if (!chosen) return null;
  const s = barState(side, chosen, sans);
  if (!s) return null;

  const change = async (label: string, run: Promise<() => Promise<unknown>>) => {
    const back = await run;
    onChange?.();
    setUndo((u) => ({ id: (u?.id ?? 0) + 1, label, run: back }));
  };
  const add = () => void change('Added to your repertoire', putMoves(s.change(new Date())));
  const own = <Link to={`/openings/repertoire?side=${side}`}>repertoire for {SIDE[side]}</Link>;
  const next = s.turn && (s.next ? `, next ${formatSans([s.next], sans.length)}` : ', no move chosen here yet');
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border px-4 py-2 text-sm">
      <span className="min-w-0 flex-[1_1_12rem] text-muted-foreground">
        {s.kind === 'none' ? (
          <>
            Your {own}
            {next || ': play a move to add it'}
          </>
        ) : s.kind === 'in' ? (
          <>
            In your {own}
            {next}
          </>
        ) : s.kind === 'conflict' ? (
          <>
            Your {own} plays <strong className="text-foreground">{formatSans([s.other.san], s.other.ply)}</strong>
          </>
        ) : (
          <>Not in your {own}</>
        )}
      </span>
      {s.kind === 'in' ? (
        <Button
          variant="outline"
          size="sm"
          title="Take the last move out of your repertoire"
          onClick={() => void change('Removed from your repertoire', removeMoves([repId(side, s.last.epd)]))}
        >
          Remove {formatSans([s.last.san], s.last.ply)}
        </Button>
      ) : s.kind === 'conflict' ? (
        <Button variant="outline" size="sm" onClick={add}>
          Use {formatSans([sans[s.other.ply]], s.other.ply)} instead
        </Button>
      ) : s.kind === 'add' ? (
        <Button variant="outline" size="sm" onClick={add}>
          <Icon name="bookmark" />
          Add to my repertoire
        </Button>
      ) : null}
      {undo && (
        <UndoBar
          key={undo.id}
          label={undo.label}
          onUndo={() => {
            void undo.run();
            setUndo(undefined);
          }}
          onDone={() => setUndo(undefined)}
        />
      )}
    </div>
  );
}
