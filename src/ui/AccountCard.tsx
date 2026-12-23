import { useEffect, useState } from 'react';
import { setAccountEmail, useAccount } from '../sync/account';
import { api, ApiError, type Me } from '../sync/api';
import { CHOICES, kindsOff, setChoice, useChoicesOff } from '../sync/choices';
import {
  deleteAccount,
  dismissNotice,
  getSyncStatus,
  signIn,
  signOut,
  syncNow,
  useSyncStatus,
  wipeCloud,
} from '../sync/scheduler';
import { codeSent, loadDraft, resendIn, saveDraft, type SignInDraft } from '../sync/signInDraft';
import { announce } from './announce';
import DeletedDialog from './DeletedDialog';
import EmailChange from './EmailChange';
import Icon from './Icon';
import MergeDialog from './MergeDialog';
import SessionsDialog from './SessionsDialog';
import { describeKinds, syncLine } from './syncText';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

/** Settings card: optional account for backing up and syncing data across browsers. */
export default function AccountCard() {
  const account = useAccount();
  return (
    <Card id="account">
      <h2>Account and sync</h2>
      {account ? <SignedIn email={account.email} token={account.token} /> : <SignIn />}
    </Card>
  );
}

function SignIn() {
  const status = useSyncStatus();
  const [draft, setDraft] = useState(loadDraft);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const email = draft.email.trim();
  const wait = resendIn(draft.sentAt, now);

  useEffect(() => {
    if (!wait) return;
    const t = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(t);
  }, [wait, now]);

  function go(next: SignInDraft) {
    setDraft(next);
    saveDraft(next);
  }
  async function send() {
    const again = draft.step === 'code' && draft.sentAt !== undefined;
    setBusy(true);
    setErr('');
    setSent('');
    try {
      await api.requestCode(email);
      const next = codeSent(email);
      setNow(next.sentAt);
      go(next);
      setCode('');
      if (again) setSent('New code sent. The earlier one works too, until it expires.');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    setBusy(true);
    setErr('');
    setSent('');
    try {
      await signIn(email, code);
      saveDraft(null); // this form goes away, or the question about combining the data is asked
      setDraft({ email, step: 'email' });
      setCode('');
    } catch (e) {
      setErr((e as Error).message);
      if (e instanceof ApiError && e.code === 'code_expired') go({ email, step: 'email' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2.5 text-sm text-muted-foreground">
        Optional. The app works fully without an account. Sign in to back up your games, reviews, annotations,
        usernames, puzzle progress, opening practice and preferences, and to sync them between browsers. Analysis still
        runs on your device.
      </p>
      <p className="mb-2.5 text-sm text-muted-foreground">
        They are stored on this site’s server with your email address. They are not end-to-end encrypted, so the owner
        of the site can read them. Deleted reviews and annotations are kept there for 30 more days, so that you can
        restore them. You can delete the cloud copy or the account here at any time.
      </p>
      {status.done && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5" role="status">
          <p className="m-0 font-medium">{status.done}</p>
          <Button variant="outline" size="sm" onClick={dismissNotice}>
            Dismiss
          </Button>
        </div>
      )}
      {status.notice && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5" role="status">
          <p className="m-0 text-destructive">{status.notice}</p>
          <Button variant="outline" size="sm" onClick={dismissNotice}>
            Dismiss
          </Button>
        </div>
      )}
      {draft.step === 'email' ? (
        <form
          className="flex flex-wrap items-center gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <Input
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={draft.email}
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            className="w-60"
            aria-label="Email address"
            aria-invalid={!!err}
            aria-describedby={err ? 'sign-in-error' : undefined}
            required
          />
          <Button type="submit" disabled={busy || !email.includes('@')}>
            {busy ? 'Sending…' : 'Email me a code'}
          </Button>
          <Button
            variant="link"
            type="button"
            disabled={busy || !email.includes('@')}
            onClick={() => {
              setErr('');
              go({ email, step: 'code' });
            }}
          >
            I already have a code
          </Button>
        </form>
      ) : (
        <>
          <p className="mb-2 text-sm wrap-anywhere text-muted-foreground">
            {draft.sentAt === undefined ? 'Enter the 6-digit code sent to ' : 'We sent a 6-digit code to '}
            <b>{email}</b>. It expires in 10 minutes.
          </p>
          <form
            className="flex flex-wrap items-center gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={code}
              autoFocus
              onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              className="w-32.5 tracking-[3px]"
              aria-label="Sign-in code"
              aria-invalid={!!err}
              aria-describedby={err ? 'sign-in-error' : undefined}
            />
            <Button type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                go({ email, step: 'email' });
                setErr('');
                setSent('');
              }}
              disabled={busy}
            >
              Use another email
            </Button>
            <Button
              variant="outline"
              type="button"
              className="tabular-nums"
              onClick={() => void send()}
              disabled={busy || wait > 0}
            >
              {wait > 0 ? `Send a new code (${wait} s)` : 'Send a new code'}
            </Button>
          </form>
        </>
      )}
      <p className="mt-2 text-sm text-muted-foreground empty:hidden" role="status">
        {sent}
      </p>
      {err && (
        <p id="sign-in-error" role="alert" className="mt-2 text-destructive">
          {err}
        </p>
      )}
      {status.merge && <MergeDialog merge={status.merge} />}
    </>
  );
}

function SignedIn({ email, token }: { email: string; token: string }) {
  const status = useSyncStatus();
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [leaving, setLeaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState('');
  const [dialog, setDialog] = useState<'sessions' | 'deleted' | null>(null);
  const off = useChoicesOff();

  // cloud item counts, refreshed after each sync
  useEffect(() => {
    if (status.state === 'syncing') return;
    let live = true;
    api.me(token).then(
      (m) => {
        if (!live) return;
        setMe(m);
        setAccountEmail(m.user.email); // changed in another browser
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [token, status.state, status.lastSyncedAt]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Uploads what is waiting first; asks when that is not possible. */
  async function leave() {
    setLeaving(true);
    const waiting = await signOut().finally(() => setLeaving(false));
    if (
      waiting &&
      getSyncStatus().state !== 'off' && // the sign-in had expired: already signed out, and the card says so
      window.confirm(
        `${waiting === 1 ? '1 change has' : `${waiting.toLocaleString()} changes have`} not been uploaded to your account yet. Sign out anyway? Everything stays in this browser and is uploaded when you sign in here again.`,
      )
    )
      await signOut(true);
  }

  const hidden = kindsOff();
  const deleted = describeKinds(
    Object.fromEntries(Object.entries(me?.deleted ?? {}).filter(([kind]) => !hidden.has(kind))),
  );
  const others = (me?.sessions ?? 1) - 1;
  const syncing = status.state === 'syncing';
  const p = status.progress;
  const line = syncing
    ? p?.done
      ? `${p.phase === 'pull' ? 'Downloading' : 'Uploading'} ${p.done.toLocaleString()}${p.total ? ` of ${p.total.toLocaleString()}` : ''}…`
      : 'Syncing…'
    : syncLine(status, navigator.onLine);

  return (
    <>
      <div className="setting">
        <div>
          <b className="wrap-anywhere">{email}</b>
          {/* the app's live region says it only when the user asked for a sync; a failure is always said */}
          <small className={status.state === 'error' ? 'text-destructive' : undefined}>{line}</small>
          <span className="sr-only" role="alert">
            {status.state === 'error' && line}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            onClick={() => {
              announce('Syncing');
              void syncNow().then(() => getSyncStatus().state === 'idle' && announce('Synced'));
            }}
            disabled={syncing}
          >
            <Icon name="cloud" />
            {syncing ? 'Syncing…' : 'Sync now'}
          </Button>
          <Button variant="outline" onClick={() => void act(leave)} disabled={busy}>
            {leaving ? 'Uploading the last changes…' : 'Sign out'}
          </Button>
        </div>
      </div>
      {changing ? (
        <EmailChange
          token={token}
          onClose={(to) => {
            setChanging(false);
            setChanged(to ? `The email was changed. Sign in with ${to} from now on.` : '');
          }}
        />
      ) : (
        <Button
          variant="link"
          className="mb-3 h-auto p-0 text-sm"
          onClick={() => {
            setChanged('');
            setChanging(true);
          }}
        >
          Change email
        </Button>
      )}
      <p className="my-1 text-sm wrap-anywhere empty:hidden" role="status">
        {changed}
      </p>
      <div className="setting">
        <div>
          <b>Cloud copy</b>
          <small>{me ? describeKinds(me.usage.kinds) || 'Empty' : '…'}</small>
        </div>
      </div>
      {/* stays while its dialog is open: after a restore there may be nothing left */}
      {(deleted || dialog === 'deleted') && (
        <div className="setting">
          <div>
            <b>Recently deleted</b>
            <small>{deleted ? `${deleted}, kept for 30 days` : 'Nothing'}</small>
          </div>
          <Dialog open={dialog === 'deleted'} onOpenChange={(open) => setDialog(open ? 'deleted' : null)}>
            <DialogTrigger asChild>
              <Button variant="outline">Restore…</Button>
            </DialogTrigger>
            {dialog === 'deleted' && <DeletedDialog token={token} onClose={() => setDialog(null)} />}
          </Dialog>
        </div>
      )}
      {me?.sessions !== undefined && (
        <div className="setting">
          <div>
            <b>Signed-in browsers</b>
            <small>
              {others > 0 ? `This one and ${others === 1 ? '1 other' : `${others} others`}` : 'Only this one'}
            </small>
          </div>
          <Dialog open={dialog === 'sessions'} onOpenChange={(open) => setDialog(open ? 'sessions' : null)}>
            <DialogTrigger asChild>
              <Button variant="outline">Show</Button>
            </DialogTrigger>
            {dialog === 'sessions' && (
              <SessionsDialog
                token={token}
                onClose={() => setDialog(null)}
                onChange={(sessions) => setMe((m) => m && { ...m, sessions })}
              />
            )}
          </Dialog>
        </div>
      )}
      <fieldset className="m-0 border-0 border-t p-0 py-3">
        <legend className="float-left mb-2 w-full p-0 text-sm font-medium">What this browser syncs</legend>
        <div className="clear-both flex flex-wrap gap-x-5 gap-y-2.5 text-sm">
          <span className="inline-flex items-center gap-2 text-muted-foreground">
            <Checkbox checked disabled aria-label="Games and usernames, always synced" /> Games and usernames
          </span>
          {CHOICES.map((c) => (
            <label key={c.id} className="inline-flex items-center gap-2">
              <Checkbox checked={!off.has(c.id)} onCheckedChange={(v) => setChoice(c.id, v === true)} /> {c.label}
            </label>
          ))}
        </div>
        {off.size > 0 && (
          <p className="mt-2 text-sm text-muted-foreground">
            What is turned off stays as it is, here and in the account.
          </p>
        )}
      </fieldset>
      <p className="mt-1 mb-2.5 text-sm text-muted-foreground">
        Changes sync automatically a few seconds after you make them. Signing out keeps everything in this browser. The
        cloud copy is not end-to-end encrypted, so the owner of the site can read it.
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          variant="danger"
          disabled={busy || syncing}
          onClick={() => {
            if (
              window.confirm(
                'Delete the cloud copy of your data? This signs out every browser that uses this account, this one included. They all keep their own data.',
              )
            )
              void act(wipeCloud);
          }}
        >
          Delete cloud copy
        </Button>
        <Button
          variant="danger"
          disabled={busy || syncing}
          onClick={() => {
            if (
              window.confirm(
                'Delete your account and its cloud copy? This cannot be undone. Data in this browser stays.',
              )
            )
              void act(deleteAccount);
          }}
        >
          Delete account
        </Button>
      </div>
      {err && (
        <p role="alert" className="mt-2 text-destructive">
          {err}
        </p>
      )}
    </>
  );
}
