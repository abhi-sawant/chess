// Builds public/puzzles/ from the CC0 lichess puzzle database.
//   npm run puzzles                    download (cached in .cache/puzzles/) and convert everything
//   npm run puzzles -- --limit 50000   only the first N puzzles (quick dev build)
//   npm run puzzles -- --file <path>   use a local lichess_db_puzzle.csv.zst (or .csv)
// Output: meta.json + gzip TSV shards (one 50-point rating band each, split into chunks of CHUNK puzzles,
// rows shuffled with a fixed seed). Format: src/puzzles/codec.ts.
import {
  appendFileSync,
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createZstdDecompress, gzipSync } from 'node:zlib';
import {
  BAND,
  META_VERSION,
  bandOf,
  encodeRow,
  parseCsvLine,
  rng32,
  shuffle,
  type PuzzleMeta,
  type ShardInfo,
} from '../src/puzzles/codec';

const URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const CHUNK = 20_000;
const CACHE = '.cache/puzzles';
const TMP = join(CACHE, 'bands');
const OUT = 'public/puzzles';

const args = process.argv.slice(2);
const arg = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const limit = Number(arg('--limit')) || Infinity;
let file = arg('--file');

async function download(): Promise<string> {
  const dest = join(CACHE, 'lichess_db_puzzle.csv.zst');
  if (existsSync(dest)) {
    console.log(`[puzzles] using cached ${dest}`);
    return dest;
  }
  mkdirSync(CACHE, { recursive: true });
  console.log(`[puzzles] downloading ${URL}`);
  const res = await fetch(URL);
  if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(`${dest}.part`));
  renameSync(`${dest}.part`, dest);
  return dest;
}

file ??= await download();
console.log(`[puzzles] reading ${file} (${(statSync(file).size / 1e6).toFixed(0)} MB)`);

// ---- pass 1: encode rows and split them into per-band temp files
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
const themes: string[] = [];
const openings: string[] = [];
const themeIx = new Map<string, number>();
const openingIx = new Map<string, number>();
const families = new Set<number>();
const ix = (list: string[], map: Map<string, number>) => (k: string) => {
  let i = map.get(k);
  if (i === undefined) {
    i = list.length;
    list.push(k);
    map.set(k, i);
  }
  return i;
};
const themeIdx = ix(themes, themeIx);
const openingIdx = ix(openings, openingIx);

const buf = new Map<number, string[]>();
let buffered = 0;
const flush = () => {
  for (const [band, rows] of buf) if (rows.length) appendFileSync(join(TMP, `${band}.tsv`), rows.join('\n') + '\n');
  buf.clear();
  buffered = 0;
};

// zstd frames start with 28 B5 2F FD, skippable frames (lichess's seekable index) with 5? 2A 4D 18;
// anything else is read as plain CSV
const head = Buffer.alloc(4);
const fd = openSync(file, 'r');
readSync(fd, head, 0, 4, 0);
closeSync(fd);
const magic = head.readUInt32LE(0);
const zstd = magic === 0xfd2fb528 || (magic & 0xfffffff0) === 0x184d2a50;
const raw = createReadStream(file);
const input = zstd ? raw.pipe(createZstdDecompress()) : raw;
const rl = createInterface({ input, crlfDelay: Infinity });
let total = 0;
let skipped = 0;
for await (const line of rl) {
  const p = parseCsvLine(line);
  if (!p) {
    if (line && !line.startsWith('PuzzleId')) skipped++;
    continue;
  }
  if (p.openings[0]) families.add(openingIdx(p.openings[0]));
  const band = bandOf(p.rating);
  let rows = buf.get(band);
  if (!rows) buf.set(band, (rows = []));
  rows.push(encodeRow(p, themeIdx, openingIdx));
  total++;
  if (++buffered >= 200_000) flush();
  if (total % 500_000 === 0) console.log(`[puzzles] ${total.toLocaleString()} read`);
  if (total >= limit) break;
}
flush();
rl.close();
raw.destroy();
console.log(
  `[puzzles] ${total.toLocaleString()} puzzles in ${readdirSync(TMP).length} bands (${skipped} malformed rows skipped)`,
);

// ---- pass 2: shuffle each band, write gzip chunks and count themes/openings
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const shards: ShardInfo[] = [];
let bytes = 0;
const bands = readdirSync(TMP)
  .map((f) => Number(f.replace('.tsv', '')))
  .sort((a, b) => a - b);
for (const band of bands) {
  const rows = readFileSync(join(TMP, `${band}.tsv`), 'utf8')
    .split('\n')
    .filter(Boolean);
  shuffle(rows, rng32(band + 1));
  for (let c = 0; c * CHUNK < rows.length; c++) {
    const part = rows.slice(c * CHUNK, (c + 1) * CHUNK);
    const name = `r${band}-${c}.tsv.gz`;
    const tc: Record<string, number> = {};
    const oc: Record<string, number> = {};
    for (const r of part) {
      const f = r.split('\t');
      if (f[7])
        for (const t of f[7].split(',')) {
          const k = String(parseInt(t, 36));
          tc[k] = (tc[k] ?? 0) + 1;
        }
      if (f[9]) {
        const k = String(parseInt(f[9].split(',')[0], 36));
        oc[k] = (oc[k] ?? 0) + 1;
      }
    }
    const gz = gzipSync(part.join('\n') + '\n', { level: 9 });
    writeFileSync(join(OUT, name), gz);
    bytes += gz.length;
    shards.push({ file: name, band, count: part.length, themes: tc, openings: oc });
  }
}
rmSync(TMP, { recursive: true, force: true });

const meta: PuzzleMeta = {
  version: META_VERSION,
  builtAt: new Date().toISOString(),
  source: URL,
  total,
  themes,
  openings,
  families: [...families].sort((a, b) => a - b),
  shards,
};
writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta));
writeFileSync(
  join(OUT, 'SOURCE.txt'),
  [
    'Puzzles from the lichess.org open database, released under CC0 1.0 (public domain).',
    `Source: ${URL}`,
    'https://database.lichess.org/#puzzles',
    `Built ${meta.builtAt}: ${total} puzzles, ${shards.length} shards of up to ${CHUNK} (${BAND}-point rating bands).`,
    '',
  ].join('\n'),
);
console.log(`[puzzles] wrote ${shards.length} shards, ${(bytes / 1e6).toFixed(1)} MB, to ${OUT}`);
