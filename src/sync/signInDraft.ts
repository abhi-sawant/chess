// The sign-in step the user is on, kept for the tab: a phone may drop the page while the code is read in the mail app.

export interface SignInDraft {
  email: string;
  step: 'email' | 'code';
  /** when this browser last asked for a code (ms); absent when the user already had one */
  sentAt?: number;
}

/** Asking again replaces the code that is on its way, and the server allows only a few an hour. */
export const RESEND_MS = 30_000;

/** Seconds until another code can be asked for. */
export function resendIn(sentAt: number | undefined, now: number): number {
  return sentAt === undefined ? 0 : Math.max(0, Math.ceil((sentAt + RESEND_MS - now) / 1000));
}

export const codeSent = (email: string) => ({ email, step: 'code' as const, sentAt: Date.now() });

const KEY = 'chess-stats:sign-in';

export function loadDraft(): SignInDraft {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as SignInDraft | null;
    if (d && typeof d.email === 'string') return { ...d, step: d.step === 'code' ? 'code' : 'email' };
  } catch {
    /* start fresh */
  }
  return { email: '', step: 'email' };
}

export function saveDraft(d: SignInDraft | null) {
  try {
    if (d) sessionStorage.setItem(KEY, JSON.stringify(d));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* it only survives while the page is open */
  }
}
