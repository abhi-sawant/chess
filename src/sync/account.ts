import { useSyncExternalStore } from 'react';

/** The signed-in sync account, kept in localStorage. null when signed out (the default). */
export interface Account {
  token: string;
  email: string;
  userId: number;
}

const KEY = 'chess-stats:account';
const subs = new Set<() => void>();
let cached: Account | null | undefined;

export function getAccount(): Account | null {
  if (cached !== undefined) return cached;
  try {
    const a = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? 'null') as Account | null;
    cached = a && typeof a.token === 'string' && typeof a.userId === 'number' ? a : null;
  } catch {
    cached = null;
  }
  return cached;
}

export function setAccount(a: Account | null) {
  cached = a;
  if (a) localStorage.setItem(KEY, JSON.stringify(a));
  else localStorage.removeItem(KEY);
  for (const s of [...subs]) s();
}

/** The account's email was changed, here or in another browser. */
export function setAccountEmail(email: string) {
  const a = getAccount();
  if (a && a.email !== email) setAccount({ ...a, email });
}

const NOTICE_KEY = 'chess-stats:sync-notice';

/** Why sync stopped by itself, kept until it is dismissed or someone signs in. */
export function getSignedOutNotice(): string | undefined {
  try {
    return globalThis.localStorage?.getItem(NOTICE_KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function setSignedOutNotice(text: string | undefined) {
  try {
    if (text) localStorage.setItem(NOTICE_KEY, text);
    else localStorage.removeItem(NOTICE_KEY);
  } catch {
    /* shown for this visit only */
  }
}

export function subscribeAccount(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}

// another tab signed in or out
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    cached = undefined;
    for (const s of [...subs]) s();
  });
}

export function useAccount(): Account | null {
  return useSyncExternalStore(subscribeAccount, getAccount, () => null);
}
