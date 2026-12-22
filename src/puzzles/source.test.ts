import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleMeta } from './codec';

const ORIGIN = 'https://chess.test';
const abs = (u: string) => new URL(u, ORIGIN).href;

const META = {
  version: 1,
  builtAt: 'b1',
  source: '',
  total: 2,
  themes: ['fork'],
  openings: [],
  families: [],
  shards: [
    { file: '1500-0.tsv.gz', band: 1500, count: 1, themes: { 0: 1 }, openings: {} },
    { file: '1550-0.tsv.gz', band: 1550, count: 1, themes: { 0: 1 }, openings: {} },
  ],
} as unknown as PuzzleMeta;

/** a Cache Storage with one cache, kept across module reloads like the browser's */
let store: Map<string, string>;
let respond: (url: string) => Response;

const network: Record<string, string> = {
  [abs('/puzzles/meta.json')]: JSON.stringify(META),
  [abs('/puzzles/1500-0.tsv.gz')]: '',
};
const online = (url: string) => (url in network ? new Response(network[url]) : new Response('', { status: 404 }));
const offline = (): Response => {
  throw new TypeError('Failed to fetch');
};

/** a fresh copy of the module: what a page reload does */
const reload = async () => {
  vi.resetModules();
  return import('./source');
};

beforeEach(() => {
  store = new Map();
  respond = online;
  const cache = {
    match: (k: string) => Promise.resolve(store.has(abs(k)) ? new Response(store.get(abs(k))) : undefined),
    put: async (k: string, r: Response) => void store.set(abs(k), await r.text()),
    keys: () => Promise.resolve([...store.keys()].map((url) => ({ url }))),
  };
  vi.stubGlobal('caches', { open: () => Promise.resolve(cache) });
  vi.stubGlobal('self', { location: { href: `${ORIGIN}/assets/worker.js` } });
  vi.stubGlobal('fetch', (u: string) => new Promise<Response>((ok) => ok(respond(abs(u)))));
});
afterEach(() => vi.unstubAllGlobals());

describe('puzzle source offline', () => {
  it('uses the saved meta.json when the network is gone, and the network one otherwise', async () => {
    expect((await (await reload()).loadMeta())?.builtAt).toBe('b1');
    respond = offline;
    expect((await (await reload()).loadMeta())?.builtAt).toBe('b1');
    respond = () => new Response('', { status: 503 });
    expect((await (await reload()).loadMeta())?.builtAt).toBe('b1');
  });

  it('is not installed when the server has no database, even with a saved copy, or offline with none', async () => {
    respond = offline;
    expect(await (await reload()).loadMeta()).toBeNull();
    respond = online;
    await (await reload()).loadMeta();
    respond = () => new Response('<!doctype html>');
    expect(await (await reload()).loadMeta()).toBeNull();
    respond = () => new Response('', { status: 404 });
    expect(await (await reload()).loadMeta()).toBeNull();
  });

  it('knows which shards are saved, for this build of the database only', async () => {
    const s = await reload();
    expect((await s.savedMeta(META)).shards).toEqual([]);
    await s.loadShard('1500-0.tsv.gz', META);
    expect((await s.savedMeta(META)).shards.map((x) => x.file)).toEqual(['1500-0.tsv.gz']);
    expect((await s.savedMeta({ ...META, builtAt: 'b2' })).shards).toEqual([]);
  });
});
