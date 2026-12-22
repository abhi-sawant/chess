// Builds src/openings/opening-data.json for the opening trainer: how often club players choose each book move, and the
// popular moves that are mistakes, with their refutation (see src/openings/pitfalls.ts for the rules).
//   npm run opening-data [-- --only italian-game,sicilian-defense] [--engines 8]
// Move counts come from the lichess opening explorer (CC0 game data). It needs a personal API token (no scopes) in the
// LICHESS_TOKEN variable or in .cache/lichess-token.txt; the token is sent to lichess only and never written anywhere.
// Everything fetched and evaluated is kept in .cache/opening-data/, so a stopped run resumes.
import { Chess } from 'chess.js';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { parseBestmove, parseInfo, type PvLine } from '../src/engine/parse';
import { bookPositions, buildBook, buildCourses, epdOf, nodeAt, type LineRow } from '../src/openings/courses';
import {
  gamesOf,
  isSuspect,
  judgePitfall,
  MIN_GAMES,
  popularMoves,
  type OpeningData,
  type PitfallRow,
  type PlayedMove,
  type PositionEval,
} from '../src/openings/pitfalls';

const RATINGS = '1200,1400,1600'; // each group reaches up to the next: 1200-1799
const SPEEDS = 'blitz,rapid,classical';
const QUICK_NODES = 200_000;
const DEEP_NODES = 2_000_000;
const PV_PLIES = 10;
const PAUSE_MS = 300;
const DIR = '.cache/opening-data';
const OUT = 'src/openings/opening-data.json';

const { values: args } = parseArgs({ options: { only: { type: 'string' }, engines: { type: 'string' } } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync(DIR, { recursive: true });

/** An append-only JSONL cache; a line cut short by a stopped run is ignored. */
function openCache<T>(file: string): { get: (k: string) => T | undefined; set: (k: string, v: T) => void } {
  const path = `${DIR}/${file}`;
  const map = new Map<string, T>();
  if (existsSync(path)) {
    for (const row of readFileSync(path, 'utf8').split('\n')) {
      try {
        const [k, v] = JSON.parse(row) as [string, T];
        map.set(k, v);
      } catch {
        // empty or partial line
      }
    }
    appendFileSync(path, '\n');
  }
  return {
    get: (k) => map.get(k),
    set: (k, v) => {
      map.set(k, v);
      appendFileSync(path, JSON.stringify([k, v]) + '\n');
    },
  };
}

interface Played {
  total: number;
  moves: PlayedMove[];
}
const explorer = openCache<Played>('explorer-1200-1800.jsonl');
const evals = openCache<PositionEval>('evals.jsonl');

// ----- the book positions

const courses = buildCourses(JSON.parse(readFileSync('src/openings/lines.json', 'utf8')) as LineRow[]);
const only = args.only?.split(',');
for (const s of only ?? []) if (!courses.some((c) => c.slug === s)) throw new Error(`No opening "${s}"`);

interface Position {
  epd: string;
  fen: string;
  ply: number;
  /** book moves here, over all openings */
  book: Set<string>;
}
const positions = new Map<string, Position>();
for (const course of courses) {
  if (only && !only.includes(course.slug)) continue;
  const book = buildBook(course);
  for (const [epd, path] of bookPositions(book)) {
    let p = positions.get(epd);
    if (!p) positions.set(epd, (p = { epd, fen: `${epd} 0 1`, ply: path.length, book: new Set() }));
    p.ply = Math.min(p.ply, path.length);
  }
}
// the book moves of a position are those of every opening, whichever ones this run covers
for (const course of courses) {
  const book = buildBook(course);
  for (const [epd, path] of bookPositions(book))
    for (const c of nodeAt(book, path)!.children) positions.get(epd)?.book.add(c.san);
}
const ordered = [...positions.values()].sort((a, b) => a.ply - b.ply);
console.log(`${ordered.length} positions`);

// ----- how often each move is played

function readToken(): string {
  const file = '.cache/lichess-token.txt';
  const token = process.env.LICHESS_TOKEN ?? (existsSync(file) ? readFileSync(file, 'utf8') : '');
  if (!token.trim()) throw new Error(`Set LICHESS_TOKEN or put a lichess API token in ${file}`);
  return token.replace(/^\uFEFF/, '').trim();
}

async function fetchPlayed(fen: string, token: string): Promise<Played> {
  const q = new URLSearchParams({
    variant: 'standard',
    fen,
    speeds: SPEEDS,
    ratings: RATINGS,
    moves: '20',
    topGames: '0',
    recentGames: '0',
  });
  for (let attempt = 1; ; attempt++) {
    let why: string;
    try {
      const r = await fetch(`https://explorer.lichess.ovh/lichess?${q}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(60_000),
      });
      if (r.ok) {
        const j = (await r.json()) as PlayedMove & { moves: PlayedMove[] };
        return {
          total: gamesOf(j),
          moves: j.moves.map(({ san, white, draws, black }) => ({ san, white, draws, black })),
        };
      }
      if (r.status === 401 || r.status === 403) throw new Error('Lichess refused the token', { cause: 'fatal' });
      why = `HTTP ${r.status}`;
      if (r.status === 429) {
        console.log('  rate limited, waiting a minute');
        await sleep(61_000);
      }
    } catch (e) {
      if (e instanceof Error && e.cause === 'fatal') throw e;
      why = e instanceof Error ? e.message : String(e);
    }
    if (attempt >= 8) throw new Error(`Lichess explorer: ${why}`);
    await sleep(attempt * 2000);
  }
}

/** games arriving at a position through the book moves seen so far */
const inflow = new Map<string, number>();
let token: string | undefined;
let fetched = 0;
let skipped = 0;
const started = Date.now();
for (const [i, p] of ordered.entries()) {
  // too few games here: nothing to learn from it, and it saves a request (only sound when the whole book is walked)
  if (!explorer.get(p.epd) && !only && p.ply > 0 && (inflow.get(p.epd) ?? 0) < MIN_GAMES) {
    skipped++;
    continue;
  }
  let played = explorer.get(p.epd);
  if (!played) {
    token ??= readToken();
    played = await fetchPlayed(p.fen, token);
    explorer.set(p.epd, played);
    if (++fetched % 100 === 0) {
      const min = (Date.now() - started) / 60_000;
      console.log(
        `  moves: ${i + 1}/${ordered.length} (${fetched} fetched, ${skipped} skipped, ${min.toFixed(1)} min)`,
      );
    }
    await sleep(PAUSE_MS);
  }
  for (const m of played.moves) {
    if (!p.book.has(m.san)) continue;
    const c = new Chess(p.fen);
    c.move(m.san);
    const to = epdOf(c.fen());
    inflow.set(to, (inflow.get(to) ?? 0) + gamesOf(m));
  }
}
console.log(`moves done: ${fetched} fetched, ${skipped} skipped (rarely reached)`);

// ----- Stockfish

/** Stockfish Lite as a child process: one search at a time. */
class Engine {
  private child = spawn(process.execPath, ['node_modules/stockfish/bin/stockfish-19-lite-single.js'], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  private onLine: (line: string) => void = () => {};
  private onFail: (e: Error) => void = () => {};

  constructor() {
    createInterface({ input: this.child.stdout }).on('line', (l) => this.onLine(l));
    this.child.on('exit', (code) => this.onFail(new Error(`Stockfish stopped (${code})`)));
    this.send('uci');
    this.send('setoption name Hash value 64');
  }
  private send(cmd: string) {
    this.child.stdin.write(cmd + '\n');
  }
  evaluate(fen: string, nodes: number): Promise<PositionEval> {
    const white = fen.split(' ')[1] === 'w';
    return new Promise((resolve, reject) => {
      let last: PvLine | null = null;
      this.onFail = reject;
      this.onLine = (l) => {
        last = parseInfo(l, white) ?? last;
        if (parseBestmove(l) === undefined) return;
        if (!last) return reject(new Error(`No eval for ${fen}`));
        const pv = last.pv.slice(0, PV_PLIES);
        resolve({ score: last.mate !== undefined ? { mate: last.mate } : { cp: last.cp! }, pv });
      };
      this.send('ucinewgame');
      this.send(`position fen ${fen}`);
      this.send(`go nodes ${nodes}`);
    });
  }
  quit() {
    this.onFail = () => {};
    this.child.kill();
  }
}

const poolSize = Math.max(1, Number(args.engines) || Math.min(8, os.cpus().length - 2));
const evalKey = (epd: string, nodes: number) => `${epd}|${nodes}`;

function finished(fen: string): PositionEval | undefined {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { score: { over: c.turn() === 'w' ? 'b' : 'w' }, pv: [] };
  if (c.isDraw()) return { score: { over: 'draw' }, pv: [] };
  return undefined;
}

/** Evaluate the positions not yet in the cache, side by side. */
async function evaluateAll(epds: Iterable<string>, nodes: number, label: string) {
  const todo = [...new Set(epds)].filter((e) => !evals.get(evalKey(e, nodes)));
  console.log(`${label}: ${todo.length} positions to evaluate`);
  let next = 0;
  let done = 0;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: Math.min(poolSize, todo.length) }, async () => {
      const engine = new Engine();
      while (next < todo.length) {
        const epd = todo[next++];
        const fen = `${epd} 0 1`;
        evals.set(evalKey(epd, nodes), finished(fen) ?? (await engine.evaluate(fen, nodes)));
        if (++done % 250 === 0) {
          const min = (Date.now() - t0) / 60_000;
          const left = (min / done) * (todo.length - done);
          console.log(`  ${label}: ${done}/${todo.length}, ${min.toFixed(1)} min, about ${left.toFixed(0)} left`);
        }
      }
      engine.quit();
    }),
  );
}

interface Candidate {
  p: Position;
  move: PlayedMove;
  total: number;
  after: string;
}
const candidates: Candidate[] = [];
for (const p of ordered) {
  const played = explorer.get(p.epd);
  if (!played) continue;
  for (const move of popularMoves(played.moves, played.total)) {
    const c = new Chess(p.fen);
    c.move(move.san);
    candidates.push({ p, move, total: played.total, after: epdOf(c.fen()) });
  }
}
const both = (list: Candidate[]) => list.flatMap((c) => [c.p.epd, c.after]);
const white = (c: Candidate) => c.p.fen.split(' ')[1] === 'w';

console.log(`${candidates.length} popular moves`);
await evaluateAll(both(candidates), QUICK_NODES, 'quick pass');
const suspects = candidates.filter((c) =>
  isSuspect(evals.get(evalKey(c.p.epd, QUICK_NODES))!.score, evals.get(evalKey(c.after, QUICK_NODES))!.score, white(c)),
);
await evaluateAll(both(suspects), DEEP_NODES, 'deep pass');

// ----- output

const data: OpeningData = { played: {}, pitfalls: {} };
for (const p of ordered) {
  const played = explorer.get(p.epd);
  if (!played || played.total < MIN_GAMES) continue;
  const book = played.moves
    .filter((m) => p.book.has(m.san))
    .sort((a, b) => gamesOf(b) - gamesOf(a))
    .map((m) => `${m.san} ${Math.round((gamesOf(m) / played.total) * 100)}`);
  if (book.length) data.played[p.epd] = book.join(' ');
}
let count = 0;
for (const c of suspects) {
  const row: PitfallRow | null = judgePitfall(
    c.p.fen,
    c.move,
    c.total,
    evals.get(evalKey(c.p.epd, DEEP_NODES))!,
    evals.get(evalKey(c.after, DEEP_NODES))!,
  );
  if (!row) continue;
  (data.pitfalls[c.p.epd] ??= []).push(row);
  count++;
}
writeFileSync(OUT, JSON.stringify(data));
console.log(
  `${suspects.length} suspects -> ${count} pitfalls in ${Object.keys(data.pitfalls).length} positions -> ${OUT}`,
);
