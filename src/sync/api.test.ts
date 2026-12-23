import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, syncApi } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('request', () => {
  it('takes a connection lost halfway through the answer for being offline, so it is tried again', async () => {
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"items":['));
        c.error(new TypeError('network error'));
      },
    });
    vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }));
    const e = await syncApi('t')
      .pull(0, 0)
      .catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).offline).toBe(true);
  });
});
