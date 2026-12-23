import { useEffect, useState } from 'react';
import { cloud, type Session } from '../sync/api';
import { timeAgo } from './timeAgo';
import { count_ } from './format';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** The browsers signed in to the account, and a way to sign the others out. Goes in a `Dialog`. */
export default function SessionsDialog({
  token,
  onClose,
  onChange,
}: {
  token: string;
  onClose: () => void;
  /** how many are signed in now */
  onChange: (n: number) => void;
}) {
  const [list, setList] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    let live = true;
    cloud.sessions(token).then(
      (r) => live && setList(r.sessions),
      (e: Error) => live && setErr(e.message),
    );
    return () => {
      live = false;
    };
  }, [token]);

  async function end(which: { id: number } | { others: true }) {
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      const { ended } = await cloud.endSessions(token, which);
      const { sessions } = await cloud.sessions(token);
      setList(sessions);
      onChange(sessions.length);
      setMsg(`${count_(ended, 'browser')} signed out.`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const others = list?.filter((s) => !s.current).length ?? 0;

  return (
    <DialogContent>
      <DialogTitle>Signed-in browsers</DialogTitle>
      <DialogDescription>
        A browser that is signed out stops syncing and keeps the data it has. The account doesn't store which browser or
        device it is.
      </DialogDescription>
      {!list && !err && <p className="text-sm text-muted-foreground">Loading…</p>}
      {list && (
        <ul className="m-0 max-h-[45dvh] list-none overflow-y-auto p-0 text-sm">
          {list.map((s) => (
            <li key={s.id} className="flex min-h-12 items-center justify-between gap-3 border-t py-2 first:border-t-0">
              <span>
                <b className="font-medium">{s.current ? 'This browser' : `Last used ${timeAgo(s.lastUsedAt)}`}</b>
                <span className="block text-xs text-muted-foreground">Signed in {day(s.createdAt)}</span>
              </span>
              {!s.current && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={`Sign out the browser signed in ${day(s.createdAt)}, last used ${timeAgo(s.lastUsedAt)}`}
                  onClick={() => void end({ id: s.id })}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground empty:hidden" role="status">
        {msg}
      </p>
      {err && (
        <p role="alert" className="text-sm text-destructive">
          {err}
        </p>
      )}
      <div className="mt-1 flex flex-wrap items-center justify-end gap-2.5">
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
        <Button variant="danger" disabled={busy || !others} onClick={() => void end({ others: true })}>
          Sign out everywhere else
        </Button>
      </div>
    </DialogContent>
  );
}
