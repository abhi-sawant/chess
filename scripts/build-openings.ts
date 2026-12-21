// Builds src/openings/openings.json and src/openings/lines.json from the CC0 lichess-org/chess-openings dataset.
// openings.json: EPD (FEN without move counters) -> [eco, name, plies], for detecting a game's opening.
// lines.json: every named line as [eco, name, SAN moves joined by spaces], in dataset order, for the opening trainer.
import { Chess } from 'chess.js';
import { writeFileSync } from 'node:fs';

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const out: Record<string, [string, string, number]> = {};
const lines: [string, string, string][] = [];

for (const f of ['a', 'b', 'c', 'd', 'e']) {
  const res = await fetch(`${BASE}${f}.tsv`);
  if (!res.ok) throw new Error(`${f}.tsv: ${res.status}`);
  const text = await res.text();
  for (const row of text.split('\n').slice(1)) {
    if (!row.trim()) continue;
    const [eco, name, pgn] = row.split('\t');
    const chess = new Chess();
    chess.loadPgn(pgn);
    const history = chess.history();
    const plies = history.length;
    const epd = chess.fen().split(' ').slice(0, 4).join(' ');
    const prev = out[epd];
    // Keep the longest/most specific line if two named lines reach one position.
    if (!prev || plies >= prev[2]) out[epd] = [eco, name, plies];
    lines.push([eco, name, history.join(' ')]);
  }
}
writeFileSync('src/openings/openings.json', JSON.stringify(out));
writeFileSync('src/openings/lines.json', JSON.stringify(lines));
console.log(`${lines.length} lines -> ${Object.keys(out).length} positions`);
