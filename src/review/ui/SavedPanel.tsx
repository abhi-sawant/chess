import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db, type StoredAnalysis } from '../../db/schema';
import { dayLabel } from '../../import/dates';
import { count_ } from '../../ui/format';
import Icon from '../../ui/Icon';
import { hasWork, type SavedAnalysis } from '../analysis';
import { movesOf, nameFor, saveAs } from '../savedAnalyses';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** On the analysis board: gives the analysis a name, and lists the ones kept. */
export default function SavedPanel({
  state,
  row,
  onSaved,
  onOpen,
  onDelete,
  onSaveGame,
}: {
  state: SavedAnalysis;
  /** the stored copy of the one on the board */
  row: StoredAnalysis | undefined;
  onSaved: (id: string) => void;
  onOpen: (r: StoredAnalysis) => void;
  onDelete: (r: StoredAnalysis) => void;
  onSaveGame: () => void;
}) {
  const list = useLiveQuery(() => db.analyses.orderBy('updatedAt').reverse().toArray(), []);
  const named = row && !row.auto ? row : undefined;
  /** what was typed, for the analysis it was typed for */
  const [typed, setTyped] = useState<{ id?: string; name: string }>();
  const suggested = row?.name ?? nameFor(state);
  const name = typed && typed.id === state.saved ? typed.name : suggested;
  const [error, setError] = useState('');
  const save = async () => {
    try {
      const id = await saveAs(state, name.trim() || suggested);
      setError('');
      setTyped(undefined);
      onSaved(id);
    } catch {
      setError("It couldn't be saved: this browser's storage is full or blocked.");
    }
  };
  return (
    <div className="grid gap-3 p-0.5">
      <form
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            className="min-w-0 flex-[1_1_10rem]"
            value={name}
            maxLength={120}
            onChange={(e) => setTyped({ id: state.saved, name: e.target.value })}
            aria-label="Name of this analysis"
          />
          <Button type="submit" disabled={named ? !name.trim() || name.trim() === named.name : !hasWork(state)}>
            {named ? 'Rename' : 'Save'}
          </Button>
          <Button type="button" variant="outline" onClick={onSaveGame}>
            Save as game
          </Button>
        </div>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : (
          named && (
            <p role="status" className="text-xs text-muted-foreground">
              Saved. Changes are kept as you make them.
            </p>
          )
        )}
      </form>
      {list && list.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {list.map((r) => (
            <li key={r.id} className={cn('flex items-center gap-1', r.id === state.saved && 'bg-accent')}>
              <button
                className="grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)] justify-items-start border-0 bg-transparent px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
                aria-current={r.id === state.saved || undefined}
                onClick={() => onOpen(r)}
              >
                <span className="max-w-full truncate font-medium">{r.name}</span>
                <span
                  className={cn('text-xs font-normal text-muted-foreground', r.id === state.saved && 'text-foreground')}
                >
                  {count_(movesOf(r), 'move')} · {dayLabel({ playedAt: r.updatedAt })}
                  {r.auto && ' · kept for now, name it to keep it'}
                </span>
              </button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${r.name}`}
                title="Delete"
                onClick={() => onDelete(r)}
              >
                <Icon name="trash" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
