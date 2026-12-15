import type { ApiGame } from './normalizeGame';

export type ImportKind = 'pgn' | 'chesscom-month' | 'chesscom-bulk' | 'chesscom-sync' | 'lichess-sync';
export interface ImportItem {
  label: string;
  pgn: string;
  api?: ApiGame;
}
export interface Extracted {
  kind: ImportKind;
  items: ImportItem[];
  errors: string[];
}

export function splitPgn(text: string): string[] {
  const parts = text
    .split(/^(?=\[Event\s)/m)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts : text.trim() ? [text.trim()] : [];
}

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

  const items = splitPgn(t).map((pgn, i) => ({ label: `PGN game ${i + 1}`, pgn }));
  return { kind: 'pgn', items, errors };
}
