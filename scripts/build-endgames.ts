/**
 * Writes src/play/solutions.json: each basic endgame played out, as UCI moves. `npm run endgame-solutions`, or
 * `-- --only <id>,<id>` to redo some.
 *
 * A win with at most 5 pieces follows the tablebase (tablebase.lichess.ovh, network): the shortest mate against the
 * longest defence. Draws and larger positions are the Full engine of node_modules against itself.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { ENDGAMES, type Endgame } from '../src/play/endgames';
import { endOf, fenNow, goalMet, playMove, startPlay, type PlayState } from '../src/play/play';

const OUT = new URL('../src/play/solutions.json', import.meta.url);
const ENGINE = new URL('../node_modules/stockfish/bin/stockfish-19-single.js', import.meta.url);
const MOVE_MS = 3000;
const TABLEBASE_PIECES = 5;
/** more half-moves than any of these needs: a line this long is going nowhere */
const MAX_PLIES = 250;

const engine = spawn(process.execPath, [fileURLToPath(ENGINE)], {
  stdio: ['pipe', 'pipe', 'inherit'],
});
// without it a search waits for an answer that never comes, and the script ends as if all went well
engine.on('exit', (code) => {
  if (code) throw new Error(`the engine stopped: ${code}`);
});
const lines = createInterface({ input: engine.stdout });
const send = (command: string) => engine.stdin.write(`${command}\n`);

/** The engine's move, and its score for the side to move (mate: ±10,000). */
function search(state: PlayState): Promise<{ uci: string; cp: number }> {
  return new Promise((resolve) => {
    let cp = 0;
    const read = (line: string) => {
      const score = /\bscore (cp|mate) (-?\d+)/.exec(line);
      if (score) cp = score[1] === 'cp' ? Number(score[2]) : Math.sign(Number(score[2])) * 10_000;
      const best = /^bestmove (\S+)/.exec(line);
      if (!best) return;
      lines.off('line', read);
      resolve({ uci: best[1], cp });
    };
    lines.on('line', read);
    const moves = state.moves.map((m) => m.uci).join(' ');
    send(`position fen ${state.start}${moves && ` moves ${moves}`}`);
    send(`go movetime ${MOVE_MS}`);
  });
}

interface TablebaseMove {
  uci: string;
  /** of the position after the move, so for the other side */
  category: string;
  dtm: number | null;
}

async function tablebaseMove(fen: string): Promise<string> {
  for (;;) {
    const res = await fetch(`https://tablebase.lichess.ovh/standard?fen=${encodeURIComponent(fen)}`);
    if (res.status === 429) {
      await new Promise((done) => setTimeout(done, 60_000));
      continue;
    }
    if (!res.ok) throw new Error(`tablebase: ${res.status}`);
    const { moves } = (await res.json()) as { moves: TablebaseMove[] };
    // the list is best first; where the distance to mate is known it decides: quickest win, slowest loss
    const top = moves.filter((m) => m.category === moves[0].category);
    const far = (m: TablebaseMove) => Math.abs(m.dtm ?? 0);
    const winning = top[0].category === 'loss';
    top.sort((a, b) => (winning ? far(a) - far(b) : far(b) - far(a)));
    return top[0].uci;
  }
}

async function solve(e: Endgame): Promise<string> {
  const pieces = e.fen.split(' ')[0].replace(/[\d/]/g, '').length;
  const perfect = e.goal === 'win' && pieces <= TABLEBASE_PIECES;
  send('ucinewgame');
  let state = startPlay(e.fen, e.side, e.goal);
  while (!endOf(state)) {
    if (state.moves.length >= MAX_PLIES) throw new Error(`${e.id}: no end after ${MAX_PLIES} half-moves`);
    let uci: string;
    let cp: number | undefined;
    if (perfect) uci = await tablebaseMove(fenNow(state));
    else {
      const found = await search(state);
      uci = found.uci;
      // the held draw is judged by what the other side thinks, as in the app
      const theirs = (state.start.split(' ')[1] === 'w') === (state.moves.length % 2 === 0) ? 'white' : 'black';
      cp = theirs === e.side ? undefined : found.cp;
    }
    const next = playMove(state, uci, cp);
    if (!next) throw new Error(`${e.id}: illegal move ${uci}`);
    state = next;
  }
  const end = endOf(state)!;
  if (!goalMet(e.goal, end, e.side)) throw new Error(`${e.id}: ended in ${end.kind}, goal not reached`);
  console.log(`${e.id}: ${state.moves.length} half-moves, ${end.kind}`);
  return state.moves.map((m) => m.uci).join(' ');
}

const only = process.argv[process.argv.indexOf('--only') + 1]?.split(',');
const chosen = process.argv.includes('--only') ? ENDGAMES.filter((e) => only.includes(e.id)) : ENDGAMES;
let solutions: Record<string, string> = {};
try {
  solutions = JSON.parse(readFileSync(OUT, 'utf8')) as Record<string, string>;
} catch {
  // the first run
}
send('uci');
send('setoption name Hash value 256');
for (const e of chosen) {
  try {
    solutions[e.id] = await solve(e);
    writeFileSync(OUT, `${JSON.stringify(solutions, null, 2)}\n`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
send('quit');
