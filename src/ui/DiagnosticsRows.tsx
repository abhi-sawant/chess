import { useEffect, useRef, useState } from 'react';
import type { LibraryReport } from '../db/libraryCheck';
import type { CheckMessage } from '../db/libraryCheck.worker';
import { db, getUsernames } from '../db/schema';
import { diagnosticsText, gatherDiagnostics } from '../diagnostics';
import { usePwa } from '../pwa/pwa';
import { getAccount } from '../sync/account';
import { getSyncStatus } from '../sync/scheduler';
import { count_, games_ } from './format';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

function describe(r: LibraryReport): string {
  const fixed = [r.fixedGames && games_(r.fixedGames), r.fixedReviews && count_(r.fixedReviews, 'review')].filter(
    Boolean,
  );
  const looked = `Checked ${games_(r.games)} and ${count_(r.reviews, 'review')}`;
  const left = r.withoutGame
    ? ` ${count_(r.withoutGame, 'review belongs', 'reviews belong')} to games that are not in this browser.`
    : '';
  return `${looked}. ${fixed.length ? `Repaired the lists and stats of ${fixed.join(' and ')}.` : 'Everything matches.'}${left}`;
}

/** Settings > App: the library check, and a text about this browser to copy into a problem report. */
export default function DiagnosticsRows() {
  const worker = useRef<Worker | null>(null);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => () => worker.current?.terminate(), []);

  function check() {
    const end = (text: string) => {
      worker.current?.terminate();
      worker.current = null;
      setChecking(false);
      setMsg(text);
    };
    setChecking(true);
    setMsg('Checking…');
    const w = new Worker(new URL('../db/libraryCheck.worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<CheckMessage>) => {
      const m = e.data;
      if ('report' in m) end(describe(m.report));
      else if ('error' in m) end(`The check stopped: ${m.error}`);
      else setMsg(`Checking ${m.done.toLocaleString()} of ${games_(m.total)}…`);
    };
    w.onerror = () => end('The check could not run. Reload and try again.');
    w.postMessage('check');
  }

  return (
    <>
      <div className="setting">
        <div>
          <b>Library check</b>
          <small role="status">
            {msg || 'Compares the lists and stats with your games and reviews, and repairs what does not match.'}
          </small>
        </div>
        <Button variant="outline" onClick={check} disabled={checking}>
          {checking ? 'Checking…' : 'Check'}
        </Button>
      </div>
      <div className="setting">
        <div>
          <b>Diagnostics</b>
          <small>Version, space used and recent errors, to add when you report a problem. No games or names.</small>
        </div>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline">Show</Button>
          </DialogTrigger>
          {open && <DiagnosticsDialog onClose={() => setOpen(false)} />}
        </Dialog>
      </div>
    </>
  );
}

function DiagnosticsDialog({ onClose }: { onClose: () => void }) {
  const { installed } = usePwa();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [d, names] = await Promise.all([gatherDiagnostics(db, getSyncStatus(), installed), getUsernames()]);
        const hide = [...names.map((n) => n.name), getAccount()?.email ?? ''];
        if (live) setText(diagnosticsText(d, hide));
      } catch (e) {
        if (live) setMsg(`Could not be collected: ${(e as Error).message}`);
      }
    })();
    return () => {
      live = false;
    };
  }, [installed]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMsg('Copied.');
    } catch {
      setMsg('Copying failed. Select the text and copy it yourself.');
    }
  }
  return (
    <DialogContent>
      <DialogTitle>Diagnostics</DialogTitle>
      <DialogDescription>
        This is all that is copied. Nothing is sent; paste it where you report the problem.
      </DialogDescription>
      <pre
        tabIndex={0}
        aria-label="Diagnostics text"
        className="m-0 max-h-[50dvh] min-h-40 overflow-auto rounded-md border bg-muted p-3 text-xs wrap-anywhere whitespace-pre-wrap"
      >
        {text || (msg ? '' : 'Collecting…')}
      </pre>
      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <span className="mr-auto text-sm text-muted-foreground" role="status">
          {msg}
        </span>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button onClick={() => void copy()} disabled={!text}>
          Copy diagnostics
        </Button>
      </div>
    </DialogContent>
  );
}
