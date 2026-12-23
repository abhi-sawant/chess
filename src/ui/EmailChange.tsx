import { useState } from 'react';
import { setAccountEmail } from '../sync/account';
import { api, ApiError } from '../sync/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

/** Moves the account to another email address, confirmed by a code sent there. */
export default function EmailChange({ token, onClose }: { token: string; onClose: (changed?: string) => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const to = email.trim();

  async function submit() {
    setBusy(true);
    setErr('');
    try {
      if (sent) {
        const { user } = await api.changeEmail(token, to, code);
        setAccountEmail(user.email);
        onClose(user.email);
        return;
      }
      await api.requestEmailCode(token, to);
      setSent(true);
    } catch (e) {
      setErr((e as Error).message);
      if (e instanceof ApiError && e.code === 'code_expired') {
        setSent(false);
        setCode('');
      }
    }
    setBusy(false);
  }

  return (
    <form
      className="border-t py-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="mb-2 text-sm wrap-anywhere text-muted-foreground">
        {sent ? (
          <>
            We sent a 6-digit code to <b>{to}</b>. It expires in 10 minutes.
          </>
        ) : (
          'We send a code to the new address. After the change you sign in with that address; the old one no longer opens this account.'
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        {sent ? (
          <Input
            key="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="123456"
            value={code}
            autoFocus
            onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
            className="w-32.5 tracking-[3px]"
            aria-label="Code from the email"
            aria-invalid={!!err}
            aria-describedby={err ? 'email-change-error' : undefined}
          />
        ) : (
          <Input
            key="email"
            type="email"
            autoComplete="email"
            placeholder="new@example.com"
            value={email}
            autoFocus
            onChange={(e) => setEmail(e.target.value)}
            className="min-w-60"
            aria-label="New email address"
            aria-invalid={!!err}
            aria-describedby={err ? 'email-change-error' : undefined}
            required
          />
        )}
        <Button type="submit" disabled={busy || (sent ? code.length !== 6 : !to.includes('@'))}>
          {busy ? 'One moment…' : sent ? 'Change email' : 'Send code'}
        </Button>
        <Button variant="outline" type="button" onClick={() => onClose()} disabled={busy}>
          Cancel
        </Button>
      </div>
      {err && (
        <p id="email-change-error" role="alert" className="mt-2 text-destructive">
          {err}
        </p>
      )}
    </form>
  );
}
