import { useId, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { saveMark } from '../../db/gameMarks';
import { db } from '../../db/schema';
import Icon from '../../ui/Icon';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

const useMark = (gameId: string) => useLiveQuery(async () => (await db.gameMarks.get(gameId)) ?? null, [gameId]);

/** Stars a game, to find it again with the Starred filter on Games. */
export function StarButton({ gameId, className }: { gameId: string; className?: string }) {
  const mark = useMark(gameId);
  const on = !!mark?.star;
  return (
    <Button
      variant="ghost"
      size="icon"
      // small and tight, inside the title's line: the name needs the room
      className={cn('-mx-1.5 -my-1 size-7', className)}
      aria-label="Star this game"
      aria-pressed={on}
      title={on ? 'Remove the star' : 'Star this game'}
      onClick={() => void saveMark(db, gameId, { star: !on })}
    >
      <Icon name="star" className={on ? 'fill-warn text-warn' : undefined} />
    </Button>
  );
}

/** What to remember from a game, in a few words. Saved on every change, so nothing waits when the page closes. */
export function LessonNote({ gameId }: { gameId: string }) {
  const mark = useMark(gameId);
  const id = useId();
  const [error, setError] = useState(false);
  /** the text while it is being edited: what is stored follows a moment later */
  const [draft, setDraft] = useState<string | null>(null);
  if (mark === undefined) return null;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm text-fg-2">
        Lesson from this game
      </label>
      <Textarea
        id={id}
        rows={2}
        maxLength={2000}
        className="field-sizing-content font-sans max-h-40 min-h-16 resize-none"
        placeholder="What to remember next time"
        value={draft ?? mark?.note ?? ''}
        onChange={(e) => {
          setDraft(e.target.value);
          saveMark(db, gameId, { note: e.target.value }).then(
            () => setError(false),
            () => setError(true),
          );
        }}
        // what was typed is stored by now, and newer text from another device may show again
        onBlur={() => !error && setTimeout(() => setDraft(null), 300)}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          The browser could not save this.
        </p>
      )}
    </div>
  );
}
