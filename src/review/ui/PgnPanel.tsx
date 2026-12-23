import { useState } from 'react';
import ExportMenu from './ExportMenu';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

/** On the analysis board: paste a FEN or a PGN to open it, and take the position or the whole analysis out again. */
export default function PgnPanel({
  fen,
  buildPgn,
  onLoad,
}: {
  fen: string;
  buildPgn: () => string;
  /** opens what was pasted and says what it was; throws a readable error */
  onLoad: (text: string) => string;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const load = () => {
    if (!text.trim()) return;
    try {
      setDone(onLoad(text));
      setError('');
      setText('');
    } catch (e) {
      setDone('');
      setError((e as Error).message);
    }
  };
  return (
    <div className="grid gap-3 p-0.5">
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <Textarea
          className="field-sizing-fixed font-mono sm:text-xs"
          rows={3}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            load();
          }}
          spellCheck={false}
          placeholder="Paste a FEN or a PGN"
          aria-label="FEN or PGN to open"
          aria-invalid={!!error}
        />
        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" disabled={!text.trim()}>
            Open
          </Button>
          <span role="status" className="min-w-0 flex-1 text-sm">
            {error ? (
              <span className="text-destructive">{error}</span>
            ) : (
              <span className="text-muted-foreground">{done}</span>
            )}
          </span>
        </div>
      </form>
      <div className="border-t border-border pt-3">
        <ExportMenu fen={fen} buildPgn={buildPgn} fileName="analysis.pgn" />
      </div>
    </div>
  );
}
