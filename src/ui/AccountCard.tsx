import { useEffect, useState } from 'react';
import { useAccount } from '../sync/account';
import { api, ApiError, type Me } from '../sync/api';
import { deleteAccount, signIn, signOut, syncNow, useSyncStatus, wipeCloud } from '../sync/scheduler';
import Icon from './Icon';
import { timeAgo } from './timeAgo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

const KIND_LABEL: Record<string, [string, string]> = {
  game: ['game', 'games'],
  review: ['review', 'reviews'],
  annotation: ['annotated game', 'annotated games'],
  puzzleAttempt: ['puzzle result', 'puzzle results'],
  puzzleRun: ['puzzle run', 'puzzle runs'],
  openingDrill: ['practised opening line', 'practised opening lines'],
};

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
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function send() {
    setBusy(true);
    setErr('');
    try {
      await api.requestCode(email.trim());
      setStep('code');
      setCode('');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    setBusy(true);
    setErr('');
    try {
      await signIn(email.trim(), code);
    } catch (e) {
      setErr((e as Error).message);
      if (e instanceof ApiError && e.code === 'code_expired') setStep('email');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-2.5 text-sm text-muted-foreground">
        Optional. The app works fully without an account. Sign in to back up your games, reviews, annotations, usernames
        and puzzle progress, and to sync them between browsers. Analysis still runs on your device.
      </p>
      {status.notice && <p className="mb-2.5 text-destructive">{status.notice}</p>}
      {step === 'email' ? (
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
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-w-60"
            aria-label="Email address"
            required
          />
          <Button type="submit" disabled={busy || !email.includes('@')}>
            {busy ? 'Sending…' : 'Email me a code'}
          </Button>
        </form>
      ) : (
        <>
          <p className="mb-2 text-sm text-muted-foreground">
            We sent a 6-digit code to <b>{email.trim()}</b>. It expires in 10 minutes.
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
            />
            <Button type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setStep('email');
                setErr('');
              }}
              disabled={busy}
            >
              Use another email
            </Button>
            <Button variant="outline" type="button" onClick={() => void send()} disabled={busy}>
              Send a new code
            </Button>
          </form>
        </>
      )}
      {err && <p className="mt-2 text-destructive">{err}</p>}
    </>
  );
}

function SignedIn({ email, token }: { email: string; token: string }) {
  const status = useSyncStatus();
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // cloud item counts, refreshed after each sync
  useEffect(() => {
    if (status.state === 'syncing') return;
    let live = true;
    api.me(token).then(
      (m) => {
        if (live) setMe(m);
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

  const syncing = status.state === 'syncing';
  const p = status.progress;
  const line = syncing
    ? p
      ? `${p.phase === 'pull' ? 'Downloading' : 'Uploading'} ${p.done.toLocaleString()}${p.total ? ` of ${p.total.toLocaleString()}` : ''}…`
      : 'Syncing…'
    : status.state === 'error'
      ? `Last attempt failed: ${status.error}`
      : `Last synced ${timeAgo(status.lastSyncedAt)}`;
  const kinds = me ? Object.entries(me.usage.kinds).filter(([k]) => KIND_LABEL[k]) : [];

  return (
    <>
      <div className="setting">
        <div>
          <b>{email}</b>
          <small className={status.state === 'error' ? 'text-destructive' : undefined}>{line}</small>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button onClick={() => void syncNow()} disabled={syncing}>
            <Icon name="cloud" />
            {syncing ? 'Syncing…' : 'Sync now'}
          </Button>
          <Button variant="outline" onClick={() => void act(signOut)} disabled={busy}>
            Sign out
          </Button>
        </div>
      </div>
      <div className="setting">
        <div>
          <b>Cloud copy</b>
          <small>
            {me
              ? `${kinds.length ? kinds.map(([k, v]) => `${v.toLocaleString()} ${KIND_LABEL[k][v === 1 ? 0 : 1]}`).join(' · ') : 'Empty'}`
              : '…'}
          </small>
        </div>
      </div>
      <p className="mt-1 mb-2.5 text-sm text-muted-foreground">
        Changes sync automatically a few seconds after you make them. Signing out keeps everything in this browser.
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          variant="danger"
          disabled={busy || syncing}
          onClick={() => {
            if (
              window.confirm(
                'Delete the cloud copy of your data? This browser keeps its data and is signed out. Sign out on your other browsers first, or they will upload their copy again.',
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
      {err && <p className="mt-2 text-destructive">{err}</p>}
    </>
  );
}
