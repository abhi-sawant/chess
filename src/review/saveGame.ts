import { Chess, DEFAULT_POSITION } from 'chess.js';
import { db, getUsernames, type Platform, type UsernameEntry } from '../db/schema';
import { importError, onlyOne } from '../import/importError';
import { runImport } from '../import/importer';
import { normalizeGame } from '../import/normalizeGame';
import { rederiveAll } from '../import/rederive';
import { sameUsername } from '../ui/usernames';
import { analysisPgn, type SavedAnalysis } from './analysis';
import { lineEnd, ROOT } from './tree';

/** "Save as game" on the analysis board: the main line with a few details, through the importer like any other PGN. */

export type Result = '1-0' | '0-1' | '1/2-1/2';
export interface GameForm {
  /** the side the user had; none: not their game */
  me: 'white' | 'black' | 'none';
  white: string;
  black: string;
  result: Result | '';
  /** yyyy-mm-dd, or empty when it isn't known */
  date: string;
  /** minutes, with the seconds added per move: "90+30" */
  time: string;
}

/** Why the analysis can't be a game, if it can't. */
export function notAGame({ tree }: SavedAnalysis): string | undefined {
  if (tree.nodes[ROOT].fen !== DEFAULT_POSITION) return 'Only a game from the normal starting position can be saved.';
  if (!tree.nodes[ROOT].children.length) return 'Play the moves of the game on the board first.';
  return undefined;
}

function resultOf({ tree, tags }: SavedAnalysis): GameForm['result'] {
  const c = new Chess(tree.nodes[lineEnd(tree, ROOT)].fen);
  if (c.isCheckmate()) return c.turn() === 'w' ? '0-1' : '1-0';
  if (c.isDraw()) return '1/2-1/2';
  const tag = tags?.Result;
  return tag === '1-0' || tag === '0-1' || tag === '1/2-1/2' ? tag : '';
}

const known = (tag: string | undefined) => (tag && tag !== '?' ? tag : '');
const day = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** What the form starts with: the tags of a pasted game, or the user's own name as White, today. */
export function startForm(a: SavedAnalysis, usernames: readonly UsernameEntry[], today: Date): GameForm {
  const white = known(a.tags?.White);
  const black = known(a.tags?.Black);
  const isMine = (n: string) => usernames.some((u) => u.name.toLowerCase() === n.toLowerCase());
  const pasted = !!(white || black);
  const own = usernames.find((u) => u.platform === 'other') ?? usernames[0];
  const date = /^\d{4}\.\d\d\.\d\d$/.exec(a.tags?.UTCDate ?? a.tags?.Date ?? '')?.[0].replaceAll('.', '-');
  const time = /^(\d+)(?:\+(\d+))?$/.exec(a.tags?.TimeControl ?? '');
  return {
    me: !pasted || isMine(white) ? 'white' : isMine(black) ? 'black' : 'none',
    white: pasted ? white : (own?.name ?? ''),
    black,
    result: resultOf(a),
    date: date ?? (pasted ? '' : day(today)),
    time: time ? `${Number(time[1]) / 60}${Number(time[2]) ? `+${time[2]}` : ''}` : '',
  };
}

/** "90+30" as PGN writes it: "5400+30". Undefined when it can't be read. */
export function timeTag(time: string): string | undefined {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:\+\s*(\d+)\s*)?$/.exec(time);
  const seconds = m && Math.round(Number(m[1]) * 60);
  return m && seconds ? `${seconds}${Number(m[2]) ? `+${Number(m[2])}` : ''}` : undefined;
}

export function formError(f: GameForm): string | undefined {
  if (f.me !== 'none' && !f[f.me].trim()) return 'Enter your name.';
  if (f.white.trim() && f.white.trim().toLowerCase() === f.black.trim().toLowerCase())
    return 'The two players have the same name.';
  if (!f.result) return 'Choose the result.';
  if (f.time.trim() && !timeTag(f.time)) return 'Write the time as minutes, or minutes+seconds: 90+30.';
  return undefined;
}

/** A name as a PGN tag can hold it: the reader of the moves stops at a quote or backslash in a tag. */
const tagText = (name: string) => name.replace(/["\\]/g, (c) => (c === '"' ? "'" : '')).trim();

/** The game as PGN, with the variations, comments and drawings of the analysis. `start`: the form before any change. */
export function gamePgn(a: SavedAnalysis, f: GameForm, start: GameForm): string {
  const tags: Record<string, string> = { Event: '?', Site: '?', Date: '????.??.??', Round: '?', ...a.tags };
  // a pasted game keeps what its tags say wherever the form was left as it was
  if (f.date !== start.date || !a.tags) {
    for (const k of ['UTCDate', 'UTCTime', 'Time', 'StartTime', 'EndDate', 'EndTime']) delete tags[k];
    tags.Date = f.date ? f.date.replaceAll('-', '.') : '????.??.??';
  }
  if (f.result !== start.result) delete tags.Termination;
  if (f.time !== start.time) {
    const time = timeTag(f.time);
    if (time) tags.TimeControl = time;
    else delete tags.TimeControl;
  }
  tags.White = tagText(f.white) || (f.me === 'none' ? 'White' : 'Opponent');
  tags.Black = tagText(f.black) || (f.me === 'none' ? 'Black' : 'Opponent');
  tags.Result = f.result || '*';
  return analysisPgn({ ...a, tags });
}

/** The usernames with the player's name in them, or undefined when it is there already. */
export function withMe(
  usernames: readonly UsernameEntry[],
  f: GameForm,
  platform: Platform,
): UsernameEntry[] | undefined {
  if (f.me === 'none') return undefined;
  const mine = { platform, name: tagText(f[f.me]) };
  return usernames.some((u) => sameUsername(u, mine)) ? undefined : [...usernames, mine];
}

/** Adds the game to the library. `added` is false when it was there already. Throws an error to show. */
export async function saveGame(
  a: SavedAnalysis,
  f: GameForm,
  start: GameForm,
): Promise<{ id: string; added: boolean }> {
  const pgn = gamePgn(a, f, start);
  try {
    const { id, platform } = normalizeGame(pgn);
    return await onlyOne(async () => {
      const names = withMe(await getUsernames(), f, platform);
      if (names) {
        await db.settings.put({ key: 'usernames', value: names });
        await rederiveAll(names);
      }
      const { addedIds, rows } = await runImport(pgn, { source: 'Analysis board' });
      if (!addedIds.length && rows.length) throw new Error(rows[0].detail);
      return { id: addedIds[0] ?? id, added: addedIds.length > 0 };
    });
  } catch (e) {
    throw new Error(importError(e), { cause: e });
  }
}
