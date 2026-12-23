// Client for the optional sync API (backend/ in this repo). Nothing here runs unless the user signs in.

export const API_BASE: string =
  (import.meta.env?.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || 'https://api.chess.slowatcoding.com';

export type SyncKind = 'setting' | 'game' | 'review' | 'annotation' | 'puzzleRun' | 'puzzleAttempt' | 'openingDrill';

/** An item as the server stores it: data is base64 of gzip-compressed JSON, null for a delete. */
export interface WireItem {
  kind: SyncKind;
  key: string;
  stamp: string;
  deleted: boolean;
  data: string | null;
}

export interface PullResult {
  items: WireItem[];
  cursor: number;
  more: boolean;
  epoch: number;
  head: number;
  reset: boolean;
}
export interface PushResult {
  cursor: number;
  epoch: number;
}

/** Live item counts per kind, and their stored (gzip) size: used to size a first download, never shown as "used". */
export interface Usage {
  kinds: Partial<Record<SyncKind, number>>;
  bytes: number;
}
export interface Me {
  user: { id: number; email: string; createdAt: string };
  usage: Usage;
}

/** What the sync engine needs from the server; tests pass an in-memory fake. */
export interface SyncApi {
  pull(since: number, epoch: number): Promise<PullResult>;
  push(epoch: number, items: WireItem[]): Promise<PushResult>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
  get offline() {
    return this.status === 0;
  }
}

async function request<T>(method: string, path: string, opts: { token?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the sync server. Check your connection.');
  }
  let text: string;
  try {
    text = await res.text();
  } catch {
    // lost halfway through the answer
    throw new ApiError(0, 'offline', 'The connection to the sync server was lost.');
  }
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // an error page of the host; as a good answer it would be taken for an empty one
    if (res.ok) throw new ApiError(502, 'bad_answer', 'The sync server sent an answer that could not be read.');
  }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, d.error ?? 'http_error', d.message ?? `The sync server answered ${res.status}.`);
  }
  return data as T;
}

export const api = {
  requestCode: (email: string) => request<{ ok: true }>('POST', '/auth/request-code', { body: { email } }),
  verify: (email: string, code: string) =>
    request<{ token: string; user: { id: number; email: string } }>('POST', '/auth/verify', { body: { email, code } }),
  logout: (token: string) => request<{ ok: true }>('POST', '/auth/logout', { token }),
  me: (token: string) => request<Me>('GET', '/me', { token }),
  wipe: (token: string) => request<{ ok: true }>('DELETE', '/sync/data', { token }),
  deleteAccount: (token: string) => request<{ ok: true }>('DELETE', '/account', { token }),
};

export type AccountApi = typeof api;

export function syncApi(token: string): SyncApi {
  return {
    pull: (since, epoch) =>
      request<PullResult>('GET', `/sync/pull?since=${since}&epoch=${epoch}&limit=1000`, { token }),
    push: (epoch, items) => request<PushResult>('POST', '/sync/push', { token, body: { epoch, items } }),
  };
}
