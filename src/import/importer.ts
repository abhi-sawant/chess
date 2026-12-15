import { addGames } from '../db/gameFacts';
import { db, getUsernames, type Game, type ImportLog, type SkippedRow, type UsernameEntry } from '../db/schema';
import { extract, type Extracted } from './detect';
import { deriveMine, normalizeGame, SkipGame } from './normalizeGame';
import { rederiveGames } from './rederive';

export interface ImportSummary extends ImportLog {
  /** Most common player names among added games that matched none of your usernames. */
  suggestions: { platform: Game['platform']; name: string; count: number }[];
}

export interface ImportOptions {
  source: string;
  usernames?: UsernameEntry[];
  onProgress?: (done: number, total: number) => void;
}

const CHUNK = 400;
const MAX_ROWS = 2000;

/** Imports raw text (format auto-detected) or items already extracted, e.g. by the Chess.com or Lichess sync. */
export async function runImport(input: string | Extracted, opts: ImportOptions): Promise<ImportSummary> {
  const usernames = opts.usernames ?? (await getUsernames());
  const { kind, items, errors } = typeof input === 'string' ? extract(input) : input;

  const rows: SkippedRow[] = errors.map((detail) => ({ label: 'file', reason: 'failed', detail }));
  let failed = errors.length;
  let duplicates = 0;
  let added = 0;
  let unmatched = 0;
  const seen = new Set<string>();
  const unmatchedNames = new Map<string, { platform: Game['platform']; name: string; count: number }>();
  const push = (r: SkippedRow) => {
    if (rows.length < MAX_ROWS) rows.push(r);
  };

  const log: ImportLog = {
    at: new Date().toISOString(),
    source: opts.source,
    kind,
    added: 0,
    duplicates: 0,
    failed: 0,
    unmatched: 0,
    rows: [],
  };
  const importId = await db.imports.add(log);

  for (let i = 0; i < items.length; i += CHUNK) {
    const batch: { game: Game; label: string }[] = [];
    for (const item of items.slice(i, i + CHUNK)) {
      try {
        const game = normalizeGame(item.pgn, item.api);
        if (seen.has(game.id)) {
          duplicates++;
          push({ label: item.label, reason: 'duplicate', detail: 'Repeated within this import' });
          continue;
        }
        seen.add(game.id);
        batch.push({ game: { ...deriveMine(game, usernames), importId }, label: item.label });
      } catch (e) {
        failed++;
        push({
          label: item.label,
          reason: 'failed',
          detail: e instanceof SkipGame ? e.message : `Unexpected error: ${(e as Error).message}`,
        });
      }
    }
    const existing = await db.games.bulkGet(batch.map((b) => b.game.id));
    const fresh: Game[] = [];
    batch.forEach((b, k) => {
      if (existing[k]) {
        duplicates++;
        push({ label: b.label, reason: 'duplicate', detail: 'Already in your library' });
        return;
      }
      fresh.push(b.game);
      if (!b.game.myColor) {
        unmatched++;
        for (const name of [b.game.white, b.game.black]) {
          const key = `${b.game.platform}:${name.toLowerCase()}`;
          const cur = unmatchedNames.get(key) ?? { platform: b.game.platform, name, count: 0 };
          cur.count++;
          unmatchedNames.set(key, cur);
        }
      }
    });
    if (fresh.length) await addGames(db, fresh);
    added += fresh.length;
    opts.onProgress?.(Math.min(i + CHUNK, items.length), items.length);
  }

  Object.assign(log, { added, duplicates, failed, unmatched, rows });
  await db.imports.put({ ...log, id: importId });
  const suggestions = [...unmatchedNames.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  return { ...log, id: importId, suggestions };
}

/** Recomputes myColor/myResult/etc. for every game after the usernames list changes. */
export async function rederiveAll(usernames: UsernameEntry[]): Promise<void> {
  await rederiveGames(db, usernames);
}
