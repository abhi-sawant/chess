import { useEffect, useState } from 'react';
import { useAccount } from '../sync/account';
import { api, ApiError, type Me } from '../sync/api';
import { deleteAccount, signIn, signOut, syncNow, useSyncStatus, wipeCloud } from '../sync/scheduler';
import Icon from './Icon';

const KIND_LABEL: Record<string, [string, string]> = {
  game: ['game', 'games'],
  review: ['review', 'reviews'],
  annotation: ['annotated game', 'annotated games'],
  puzzleAttempt: ['puzzle result', 'puzzle results'],
  puzzleRun: ['puzzle run', 'puzzle runs'],
};

export function timeAgo(iso?: string): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

/** Settings card: optional account for backing up and syncing data across browsers. */
export default function AccountCard() {
  const account = useAccount();
  return (
    <section className="card" id="account">
      <h2>Account and sync</h2>
      {account ? <SignedIn email={account.email} token={account.token} /> : <SignIn />}
    </section>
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
      <p className="muted" style={{ marginBottom: 10 }}>
        Optional. The app works fully without an account. Sign in to back up your games, reviews, annotations, usernames
        and puzzle progress, and to sync them between browsers. Analysis still runs on your device.
      </p>
      {status.notice && (
        <p className="bad" style={{ marginBottom: 10 }}>
          {status.notice}
        </p>
      )}
      {step === 'email' ? (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <input
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={{ minWidth: 240 }}
            aria-label="Email address"
            required
          />
          <button className="primary" type="submit" disabled={busy || !email.includes('@')}>
            {busy ? 'Sending…' : 'Email me a code'}
          </button>
        </form>
      ) : (
        <>
          <p className="muted" style={{ marginBottom: 8 }}>
            We sent a 6-digit code to <b>{email.trim()}</b>. It expires in 10 minutes.
          </p>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={code}
              autoFocus
              onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
              style={{ width: 130, letterSpacing: 3 }}
              aria-label="Sign-in code"
            />
            <button className="primary" type="submit" disabled={busy || code.length !== 6}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('email');
                setErr('');
              }}
              disabled={busy}
            >
              Use another email
            </button>
            <button type="button" onClick={() => void send()} disabled={busy}>
              Send a new code
            </button>
          </form>
        </>
      )}
      {err && (
        <p className="bad" style={{ marginTop: 8 }}>
          {err}
        </p>
      )}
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
          <small className={status.state === 'error' ? 'bad' : undefined}>{line}</small>
        </div>
        <div className="row">
          <button className="primary" onClick={() => void syncNow()} disabled={syncing}>
            <Icon name="cloud" />
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <button onClick={() => void act(signOut)} disabled={busy}>
            Sign out
          </button>
        </div>
      </div>
      <div className="setting">
        <div>
          <b>Cloud copy</b>
          <small>
            {me
              ? `${kinds.length ? kinds.map(([k, v]) => `${v!.toLocaleString()} ${KIND_LABEL[k][v === 1 ? 0 : 1]}`).join(' · ') : 'Empty'}`
              : '…'}
          </small>
        </div>
      </div>
      <p className="muted" style={{ margin: '4px 0 10px' }}>
        Changes sync automatically a few seconds after you make them. Signing out keeps everything in this browser.
      </p>
      <div className="row">
        <button
          className="danger"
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
        </button>
        <button
          className="danger"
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
        </button>
      </div>
      {err && (
        <p className="bad" style={{ marginTop: 8 }}>
          {err}
        </p>
      )}
    </>
  );
}
