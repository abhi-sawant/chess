// Client for the optional sync API (backend/ in this repo). Nothing here runs unless the user signs in.

export const API_BASE: string =
  (import.meta.env?.VITE_API_BASE as string | undefined)?.replace(/\/$/, '') || 'https://api.chess.slowatcoding.com';

export type SyncKind =
  | 'setting'
  | 'game'
  | 'review'
  | 'annotation'
  | 'gameMark'
  | 'puzzleRun'
  | 'puzzleAttempt'
  | 'puzzleCard'
  | 'puzzleSet'
  | 'openingDrill'
  | 'repertoire'
  | 'analysis'
  | 'pref';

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
  /** how many deleted items can be restored, and how many browsers are signed in */
  deleted?: Partial<Record<SyncKind, number>>;
  sessions?: number;
}

/** A signed-in browser. The server knows nothing that could name it. */
export interface Session {
  id: number;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

/** A review or annotation that was deleted, which the server keeps for 30 days. */
export interface DeletedItem {
  kind: SyncKind;
  key: string;
  deletedAt: string;
}

/** What the sync engine needs from the server; tests pass an in-memory fake. */
export interface SyncApi {
  pull(since: number, epoch: number, limit?: number): Promise<PullResult>;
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

const TIMEOUT_MS = 30_000;
const SYNC_TIMEOUT_MS = 180_000; // up to 4 MB each way, on a slow connection; or a large account to delete

interface RequestOpts {
  token?: string;
  body?: unknown;
  /** ends the request early */
  signal?: AbortSignal;
  timeout?: number;
}

async function request<T>(method: string, path: string, opts: RequestOpts = {}): Promise<T> {
  const stop = new AbortController();
  const cancel = () => stop.abort();
  if (opts.signal?.aborted) cancel();
  opts.signal?.addEventListener('abort', cancel);
  const timer = setTimeout(cancel, opts.timeout ?? TIMEOUT_MS);
  try {
    return await send<T>(method, path, opts, stop.signal);
  } catch (e) {
    if (stop.signal.aborted && !opts.signal?.aborted)
      throw new ApiError(0, 'timeout', 'The sync server took too long to answer.');
    throw e;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', cancel);
  }
}

async function send<T>(method: string, path: string, opts: RequestOpts, signal: AbortSignal): Promise<T> {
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
      signal,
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
  wipe: (token: string) => request<{ ok: true }>('DELETE', '/sync/data', { token, timeout: SYNC_TIMEOUT_MS }),
  requestEmailCode: (token: string, email: string) =>
    request<{ ok: true }>('POST', '/account/request-email-code', { token, body: { email } }),
  changeEmail: (token: string, email: string, code: string) =>
    request<{ user: { id: number; email: string } }>('POST', '/account/email', { token, body: { email, code } }),
  deleteAccount: (token: string) => request<{ ok: true }>('DELETE', '/account', { token, timeout: SYNC_TIMEOUT_MS }),
};

export type AccountApi = typeof api;

/** What the Settings page asks for in its dialogs. */
export const cloud = {
  sessions: (token: string) => request<{ sessions: Session[] }>('GET', '/account/sessions', { token }),
  /** ends the sign-in with this id, or every one but this */
  endSessions: (token: string, which: { id: number } | { others: true }) =>
    request<{ ended: number }>('POST', '/account/sessions/end', { token, body: which }),
  deleted: (token: string, after: number) =>
    request<{ items: DeletedItem[]; cursor: number; more: boolean }>('GET', `/sync/deleted?after=${after}`, { token }),
  restore: (token: string, items: Pick<DeletedItem, 'kind' | 'key'>[]) =>
    request<{ restored: number }>('POST', '/sync/restore', { token, body: { items } }),
};
export type CloudApi = typeof cloud;

export function syncApi(token: string, signal?: AbortSignal): SyncApi {
  const opts = { token, signal, timeout: SYNC_TIMEOUT_MS };
  return {
    pull: (since, epoch, limit = 1000) =>
      request<PullResult>('GET', `/sync/pull?since=${since}&epoch=${epoch}&limit=${limit}`, opts),
    push: (epoch, items) => request<PushResult>('POST', '/sync/push', { ...opts, body: { epoch, items } }),
  };
}
