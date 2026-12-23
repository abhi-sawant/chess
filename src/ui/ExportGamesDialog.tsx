import { useEffect, useRef, useState } from 'react';
import { loadPrefs } from '../engine/prefs';
import type { ExportJob, ExportMessage } from '../gamesExport.worker';
import { games_ } from './format';
import { Button } from '@/components/ui/button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ui/button-group';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

function save(file: Blob) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = `chess-stats-games-${new Date().toISOString().slice(0, 10)}.pgn`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** These games as one PGN file, as imported or with their reviews and notes. */
export default function ExportGamesDialog({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const [annotated, setAnnotated] = useState(false);
  const [done, setDone] = useState<number>();
  const [error, setError] = useState('');
  const worker = useRef<Worker>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  function run() {
    const w = new Worker(new URL('../gamesExport.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setError('');
    setDone(0);
    const fail = (message: string) => {
      w.terminate();
      setDone(undefined);
      setError(`Export failed: ${message}`);
    };
    w.onmessage = ({ data }: MessageEvent<ExportMessage>) => {
      if ('done' in data) setDone(data.done);
      else if ('error' in data) fail(data.error);
      else {
        save(data.file);
        onClose();
      }
    };
    w.onerror = (e) => fail(e.message || 'the export crashed');
    w.postMessage({ ids, annotated: annotated ? loadPrefs().method : undefined } satisfies ExportJob);
  }
  const busy = done !== undefined;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle className="pr-6">Export {games_(ids.length)} as PGN</DialogTitle>
        <ButtonGroup aria-label="What to export">
          <ButtonGroupItem active={!annotated} disabled={busy} onClick={() => setAnnotated(false)}>
            Plain
          </ButtonGroupItem>
          <ButtonGroupItem active={annotated} disabled={busy} onClick={() => setAnnotated(true)}>
            Annotated
          </ButtonGroupItem>
        </ButtonGroup>
        <DialogDescription>
          {annotated
            ? 'Adds the engine scores, marked mistakes and better lines of reviewed games, and your own notes. Games with neither are exported as they were imported.'
            : 'The games as they were imported.'}
        </DialogDescription>
        {busy && (
          <progress className="w-full" value={done} max={Math.max(1, ids.length)} aria-label="Export progress" />
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="mt-1 flex flex-wrap justify-end gap-2.5">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={run}>
            {busy ? 'Exporting…' : 'Export'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
