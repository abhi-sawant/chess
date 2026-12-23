import type { ApiGame } from './normalizeGame';

export type ImportKind = 'pgn' | 'chesscom-month' | 'chesscom-bulk' | 'chesscom-sync' | 'lichess-sync' | 'mixed';
export interface ImportItem {
  label: string;
  pgn: string;
  api?: ApiGame;
  /** the file it is from, when there are several */
  file?: string;
  /** the site's rated flag, when it isn't in `api` */
  rated?: boolean;
  /** when a correspondence game finished (ISO), if the PGN doesn't say */
  endedAt?: string;
}
export interface Extracted {
  kind: ImportKind;
  items: ImportItem[];
  errors: string[];
}

const MOVE = /(?:^|[\s.])(?:[KQRBN]?[a-h]?[1-8]?[x-]?[a-h][1-8]|O-O|0-0)(?![\w])/;
const RESULT = /(?:^|\s)(?:1-0|0-1|1\/2-1\/2|\*)(?=\s|$)/;

/** Whether the text between two tags is the end of a game, and not a comment line or a tag written in an odd way. */
function endsGame(gap: string): boolean {
  if (!gap.trim()) return false;
  const text = gap.replace(/^\s*[[;%].*$/gm, '');
  return MOVE.test(text) || RESULT.test(text);
}

/** One text per game. A new game starts at a tag that follows moves, or at a second Event tag. */
export function splitPgn(text: string): string[] {
  const starts = [0];
  let events = 0;
  let end = 0; // of the last tag line
  for (const m of text.matchAll(/^\[(\w+)\s+".*$/gm)) {
    const isEvent = m[1] === 'Event';
    if (endsGame(text.slice(end, m.index)) || (isEvent && events > 0)) {
      starts.push(m.index);
      events = 0;
    }
    if (isEvent) events++;
    end = m.index + m[0].length;
  }
  return starts.map((from, i) => text.slice(from, starts[i + 1]).trim()).filter(Boolean);
}

/** Something a game could be read from: a tag, or a move. */
const looksLikePgn = (t: string) => /^\[\w+\s+"/m.test(t) || MOVE.test(t);

export function fromApiGames(games: unknown, prefix: string, errors: string[]): ImportItem[] {
  if (!Array.isArray(games)) return [];
  const items: ImportItem[] = [];
  games.forEach((g, i) => {
    const api = g as ApiGame;
    if (api && typeof api.pgn === 'string') items.push({ label: api.url ?? `${prefix} #${i + 1}`, pgn: api.pgn, api });
    else errors.push(`${prefix} #${i + 1}: no pgn field`);
  });
  return items;
}

/** Looks at the shape of the input and picks the importer. Throws a readable error if nothing fits. */
export function extract(text: string): Extracted {
  const t = text.trim();
  if (!t) throw new Error('The input is empty.');
  const errors: string[] = [];

  // PGN tag pairs also start with "[", so JSON arrays are told apart from them.
  const looksJson = t[0] === '{' || (t[0] === '[' && !/^\[\w+\s+"/.test(t));
  if (looksJson) {
    let json: unknown;
    try {
      json = JSON.parse(t);
    } catch {
      throw new Error('That looks like JSON but could not be parsed.');
    }
    if (Array.isArray(json)) {
      return { kind: 'chesscom-month', items: fromApiGames(json, 'game', errors), errors };
    }
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.games)) {
      return { kind: 'chesscom-month', items: fromApiGames(obj.games, 'game', errors), errors };
    }
    const entries = Object.entries(obj).filter(
      ([, v]) => v && typeof v === 'object' && Array.isArray((v as { games?: unknown }).games),
    );
    if (entries.length > 0) {
      const items = entries.flatMap(([k, v]) =>
        fromApiGames((v as { games: unknown }).games, k.split('/').slice(-2).join('/'), errors),
      );
      return { kind: 'chesscom-bulk', items, errors };
    }
    throw new Error('Unrecognised JSON. Expected a Chess.com month ({"games":[...]}) or an object of months.');
  }

  if (!looksLikePgn(t)) throw new Error('This is not a PGN: there are no moves or game tags in it.');
  const items = splitPgn(t).map((pgn, i) => ({ label: `PGN game ${i + 1}`, pgn }));
  return { kind: 'pgn', items, errors };
}

/**
 * Several files, each read on its own: they need not be of one kind, and one that can't be read doesn't stop the others.
 * An Error as the text is a file the browser couldn't read (a folder, a deleted file).
 * Problems name their file. Throws when none of them has a game.
 */
export function extractFiles(files: { name: string; text: string | Error }[]): Extracted {
  const read = (text: string | Error) => {
    if (typeof text !== 'string') throw text;
    return extract(text);
  };
  if (files.length === 1) return read(files[0].text);
  const items: ImportItem[] = [];
  const errors: string[] = [];
  const kinds = new Set<ImportKind>();
  for (const { name, text } of files) {
    try {
      const one = read(text);
      for (const item of one.items) items.push({ ...item, label: `${name}: ${item.label}`, file: name });
      for (const e of one.errors) errors.push(`${name}: ${e}`);
      kinds.add(one.kind);
    } catch (e) {
      errors.push(`${name}: ${(e as Error).message}`);
    }
  }
  if (!items.length) throw new Error(errors.join(' ') || 'There are no games in these files.');
  return { kind: kinds.size === 1 ? [...kinds][0] : 'mixed', items, errors };
}
