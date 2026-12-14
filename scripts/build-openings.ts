// Builds src/openings/openings.json from the CC0 lichess-org/chess-openings dataset.
// Map key: EPD (FEN without move counters). Value: [eco, name, plies].
import { Chess } from 'chess.js';
import { writeFileSync } from 'node:fs';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const out: Record<string, [string, string, number]> = {};
let lines = 0;

for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(`${BASE}${f}.tsv`);
  if (!res.ok) throw new Error(`${f}.tsv: ${res.status}`);
  const text = await res.text();
  for (const row of text.split('\n').slice(1)) {
    if (!row.trim()) continue;
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    const plies = chess.history().length;
    const epd = chess.fen().split(' ').slice(0, 4).join(' ');
    const prev = out[epd];
    // Keep the longest/most specific line if two named lines reach one position.
    if (!prev || plies >= prev[2]) out[epd] = [eco, name, plies];
    lines++;
  }
}
writeFileSync('src/openings/openings.json', JSON.stringify(out));
console.log(`${lines} lines -> ${Object.keys(out).length} positions`);
