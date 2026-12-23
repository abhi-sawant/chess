import { DEFAULT_POSITION } from 'chess.js';
import { useState, type ReactNode } from 'react';
import { canCastle, emptySetup, setupFromFen, setupToFen, type Setup } from '../setup';
import Icon from '../../ui/Icon';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

interface Props {
  setup: Setup;
  onSetup: (s: Setup) => void;
  /** take back the last change; absent when there is none */
  onUndo?: () => void;
  /** why the position can't be analysed yet */
  error?: string;
  /** the engine's answer for the position, as it is being edited */
  result?: ReactNode;
  onFlip: () => void;
  onDone: () => void;
  onCancel: () => void;
}

const RIGHTS = [
  ['K', 'White O-O'],
  ['Q', 'White O-O-O'],
  ['k', 'Black O-O'],
  ['q', 'Black O-O-O'],
] as const;

/** Everything about a position that isn't a piece on a square, next to the `BoardEditor`. */
export default function PositionPanel({ setup, onSetup, onUndo, error, result, onFlip, onDone, onCancel }: Props) {
  // What is typed in the FEN field. It stands for the board as it was then: once that changes, the field shows its FEN.
  const [typed, setTyped] = useState<{ text: string; setup: Setup } | null>(null);
  const draft = typed?.setup === setup ? typed.text : null;
  // a FEN that can't be read stays in the field, also after leaving it: the board is not that position
  const badFen = draft !== null && !setupFromFen(draft);

  return (
    <>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 max-sm:px-4">
        <p className="text-sm text-muted-foreground">
          Drag pieces onto the board, and off it to remove them. Or click a piece, then the squares to put it on.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => onSetup(setupFromFen(DEFAULT_POSITION)!)}>
            Starting position
          </Button>
          <Button variant="outline" onClick={() => onSetup(emptySetup())}>
            Clear board
          </Button>
          <Button variant="outline" disabled={!onUndo} onClick={onUndo}>
            <Icon name="retry" />
            Undo
          </Button>
          <Button variant="outline" onClick={onFlip} title="Flip board (F)">
            Flip board
          </Button>
        </div>
        <div className="grid gap-1.5">
          <h2>Side to move</h2>
          <ButtonGroup aria-label="Side to move">
            {(['w', 'b'] as const).map((c) => (
              <ButtonGroupItem
                key={c}
                active={setup.turn === c}
                onClick={() => onSetup({ ...setup, turn: c, enPassant: '-' })}
              >
                {c === 'w' ? 'White' : 'Black'}
              </ButtonGroupItem>
            ))}
          </ButtonGroup>
        </div>
        <fieldset className="m-0 grid gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 text-base font-semibold">Castling</legend>
          <div className="grid grid-cols-2 gap-2 text-sm">
            {RIGHTS.map(([right, label]) => {
              const possible = canCastle(setup.pieces, right);
              return (
                <label
                  key={right}
                  className={possible ? 'flex items-center gap-2' : 'flex items-center gap-2 text-muted-foreground'}
                  title={possible ? undefined : 'The king and the rook have to be on their home squares'}
                >
                  <Checkbox
                    disabled={!possible}
                    checked={possible && setup.castling.includes(right)}
                    onCheckedChange={(v) =>
                      onSetup({ ...setup, castling: setup.castling.replace(right, '') + (v === true ? right : '') })
                    }
                  />
                  {label}
                </label>
              );
            })}
          </div>
        </fieldset>
        <label className="grid gap-1.5">
          <span className="text-base font-semibold">FEN</span>
          <Input
            value={draft ?? setupToFen(setup)}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={badFen}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const s = setupFromFen(e.target.value);
              setTyped({ text: e.target.value, setup: s ?? setup });
              if (s) onSetup(s);
            }}
            onBlur={() => !badFen && setTyped(null)}
          />
          {badFen && <span className="text-sm text-destructive">This isn&apos;t a valid FEN.</span>}
        </label>
      </div>
      <div className="grid gap-3 border-t border-border p-4 review-short:gap-1 review-short:p-2">
        <div className="min-h-5 text-sm" aria-live="polite">
          {badFen ? null : error ? <span className="text-destructive">{error}</span> : result}
        </div>
        <div className="flex gap-2">
          <Button
            size="lg"
            className="flex-1 review-short:px-2 review-short:text-sm"
            disabled={!!error || badFen}
            onClick={onDone}
          >
            Play from here
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="px-4 review-short:px-2 review-short:text-sm"
            onClick={onCancel}
          >
            Cancel
          </Button>
        </div>
      </div>
    </>
  );
}
