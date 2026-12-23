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
const online = (url: string) => {
  const file = url.split('?')[0];
  return file in network ? new Response(network[file]) : new Response('', { status: 404 });
};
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
    delete: (k: string) => Promise.resolve(store.delete(abs(k))),
  };
  vi.stubGlobal('caches', {
    open: () => Promise.resolve(cache),
    delete: () => Promise.resolve(store.clear()),
  });
  vi.stubGlobal('self', { location: { href: `${ORIGIN}/assets/worker.js` } });
  vi.stubGlobal('fetch', (u: string) => new Promise<Response>((ok) => ok(respond(abs(u)))));
});
afterEach(() => vi.unstubAllGlobals());

describe('finding a puzzle by id', () => {
  const shard = (band: number, i: number) => ({
    file: `r${band}-${i}.tsv.gz`,
    band,
    count: 1,
    themes: {},
    openings: {},
  });
  const row = (id: string, rating: number) => `${id}\t8/8/8/8/8/8/8/8 w - - 0 1\te2e4\t${rating}\t80\t90\t10\t\t\t`;
  // 14 files per band, as around 1200
  const bands = [1000, 1050, 1100, 1150, 1200, 1250, 1300];
  const meta = { ...META, shards: bands.flatMap((b) => Array.from({ length: 14 }, (_, i) => shard(b, i))) };
  let fetched: string[];
  beforeEach(() => {
    fetched = [];
    respond = (url) => {
      const [, band, i] = /r(\d+)-(\d+)/.exec(url)!;
      fetched.push(`${band}-${i}`);
      return new Response(row(`p${band}-${i}`, Number(band) + 40));
    };
  });

  it("goes through every file of the puzzle's own band before any other", async () => {
    const s = await reload();
    expect((await s.findPuzzle('p1100-13', meta, { ratingHint: 1140 }))?.id).toBe('p1100-13');
    expect(fetched).toEqual(Array.from({ length: 14 }, (_, i) => `1100-${i}`));
  });

  it('starts with the files already on this device', async () => {
    await (await reload()).loadShard('r1100-9.tsv.gz', meta);
    fetched = [];
    expect((await (await reload()).findPuzzle('p1100-9', meta, { ratingHint: 1149 }))?.id).toBe('p1100-9');
    expect(fetched).toEqual([]);
  });

  it('then tries a few files of the nearest bands, and gives up', async () => {
    const s = await reload();
    expect((await s.findPuzzle('p1150-3', meta, { ratingHint: 1140 }))?.id).toBe('p1150-3');
    fetched = [];
    expect(await (await reload()).findPuzzle('nope', { ...meta, builtAt: 'b2' }, { ratingHint: 1140 })).toBeUndefined();
    expect(fetched).toHaveLength(14 + 12);
  });

  it('looks only at the files on this device without a rating, and everywhere when asked', async () => {
    const s = await reload();
    expect(await s.findPuzzle('p1200-4', meta)).toBeUndefined();
    expect(fetched).toEqual([]);
    await s.loadShard('r1200-4.tsv.gz', meta);
    expect((await s.findPuzzle('p1200-4', meta))?.id).toBe('p1200-4');
    const progress: number[] = [];
    const o = { everywhere: true, onProgress: (n: number) => progress.push(n) };
    expect((await s.findPuzzle('p1000-3', meta, o))?.id).toBe('p1000-3');
    expect(progress).toEqual([0, 1, 2, 3, 4]); // the saved file, then the others in order
  });

  it('stops between files when the page is left', async () => {
    const s = await reload();
    const left = new AbortController();
    const o = { everywhere: true, signal: left.signal, onProgress: (n: number) => void (n === 2 && left.abort()) };
    expect(await s.findPuzzle('nope', meta, o)).toBeUndefined();
    expect(fetched).toHaveLength(3);
  });

  it('keeps few files unpacked, fewer on a phone', async () => {
    const keep = async () => {
      const s = await reload();
      for (let i = 0; i < 8; i++) await s.loadShard(`r1200-${i}.tsv.gz`, meta);
      return [...s.loadedFiles()];
    };
    expect(await keep()).toEqual([4, 5, 6, 7].map((i) => `r1200-${i}.tsv.gz`));
    vi.stubGlobal('navigator', { userAgent: 'Android' });
    expect(await keep()).toHaveLength(2);
  });

  it('rebuilds a puzzle from its attempt', async () => {
    const { puzzleFromAttempt } = await reload();
    const a = {
      puzzleId: 'x',
      at: '',
      mode: 'storm' as const,
      solved: false,
      hinted: false,
      ms: 1,
      puzzleRating: 1140,
      themes: ['fork'],
      fen: 'f',
      firstMove: 'e2e4',
    };
    expect(puzzleFromAttempt(a)).toBeUndefined();
    expect(puzzleFromAttempt({ ...a, moves: 'e2e4 e7e5' })).toMatchObject({
      id: 'x',
      fen: 'f',
      moves: ['e2e4', 'e7e5'],
    });
    expect(puzzleFromAttempt({ ...a, puzzleId: 'g-ab-1-24', moves: 'e2e4 e7e5' })).toMatchObject({
      source: 'mine',
      gameId: 'ab-1',
      ply: 24,
    });
  });
});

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
    expect([...(await s.savedFiles(META))]).toEqual([]);
    await s.loadShard('1500-0.tsv.gz', META);
    expect([...(await s.savedFiles(META))]).toEqual(['1500-0.tsv.gz']);
    expect([...(await s.savedFiles({ ...META, builtAt: 'b2' }))]).toEqual([]);
  });

  it('asks for a file by its build, and deletes the files of older builds', async () => {
    const asked: string[] = [];
    respond = (url) => {
      asked.push(url);
      return online(url);
    };
    await (await reload()).loadShard('1500-0.tsv.gz', META);
    expect(asked).toEqual([abs('/puzzles/1500-0.tsv.gz?v=b1')]);
    respond = (url) =>
      url.endsWith('meta.json') ? new Response(JSON.stringify({ ...META, builtAt: 'b2' })) : online(url);
    const s = await reload();
    const meta = (await s.loadMeta())!;
    expect([...store.keys()]).toEqual([abs('/puzzles/meta.json')]);
    await s.loadShard('1500-0.tsv.gz', meta);
    await (await reload()).loadMeta(); // the same build: its file stays
    expect(store.size).toBe(2);
    expect(await s.clearPuzzleCache()).toBe(1);
    expect(store.size).toBe(0);
  });

  it('tells a server that has no database from one that does not answer', async () => {
    const problem = async (r: typeof respond) => {
      respond = r;
      const s = await reload();
      expect(await s.loadMeta()).toBeNull();
      return s.metaProblem();
    };
    expect(await problem(offline)).toBe('unreachable');
    expect(await problem(() => new Response('', { status: 503 }))).toBe('unreachable');
    expect(await problem(() => new Response('', { status: 429 }))).toBe('unreachable');
    expect(await problem(() => new Response('', { status: 404 }))).toBe('missing');
    expect(await problem(() => new Response('<!doctype html>'))).toBe('missing');
    respond = online;
    const s = await reload();
    await s.loadMeta();
    expect(s.metaProblem()).toBeUndefined();
  });
});
