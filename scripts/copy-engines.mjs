// Copies the Stockfish 19 WASM builds from node_modules/stockfish/bin into public/engines
// so Vite serves them same-origin (fully local, no CDN). Run by `npm run engines`,
// automatically before dev/build.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish');
const out = join(root, 'public', 'engines');

const FILES = [
  'stockfish-19-lite-single.js',
  'stockfish-19-lite-single.wasm', // default, ~1.7 MB
  'stockfish-19-lite.js',
  'stockfish-19-lite.wasm', // multi-thread, needs COOP/COEP
  'stockfish-19-single.js',
  'stockfish-19-single.wasm', // full NNUE, ~94 MB, opt-in
];

if (!existsSync(join(src, 'bin'))) {
  console.warn('[engines] node_modules/stockfish not found, run `npm install` first');
  process.exit(0);
}
mkdirSync(out, { recursive: true });
for (const f of FILES) copyFileSync(join(src, 'bin', f), join(out, f));
copyFileSync(join(src, 'Copying.txt'), join(out, 'LICENSE-GPL-3.0.txt'));
writeFileSync(
  join(out, 'SOURCE.txt'),
  [
    'Stockfish 19 (tag sf_19), GNU GPL v3.',
    'Source: https://github.com/official-stockfish/Stockfish/releases/tag/sf_19',
    'WebAssembly build: stockfish.js 19.0.2 by Nathan Rugg (GPL-3.0).',
    'Source: https://github.com/nmrugg/stockfish.js',
    '',
  ].join('\n'),
);
console.log(`[engines] copied ${FILES.length} files to public/engines`);
