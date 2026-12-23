import { addGames, putGames } from '../db/gameFacts';
import { db, getUsernames, type Game, type ImportLog, type SkippedRow, type UsernameEntry } from '../db/schema';
import { deriveMine } from './deriveMine';
import { extract, type Extracted, type ImportItem, type ImportKind } from './detect';
import { gameLink } from './gameLink';
import { normalizeGame, SkipGame } from './normalizeGame';
import { rederiveGames } from './rederive';

export interface ImportSummary extends ImportLog {
  /** Most common player names among added games that matched none of your usernames. */
  suggestions: { platform: Game['platform']; name: string; count: number }[];
}

export interface ImportOptions {
  source: string;
  usernames?: UsernameEntry[];
  onProgress?: (done: number, total: number, added: number) => void;
}

const CHUNK = 200;
const MAX_ROWS = 2000;

/** An import that takes its games in parts, e.g. a sync as they are downloaded. Each part is stored before `add` returns. */
export interface ImportSession {
  /** counts so far */
  readonly log: Readonly<ImportLog>;
  add(items: ImportItem[], errors?: string[], onChunk?: (done: number) => void): Promise<void>;
  /** Matches the games again if the usernames changed meanwhile, and returns the result. */
  finish(): Promise<ImportSummary>;
}

/** What a stored or waiting game is compared by when its id differs: the same address and the same moves. */
const samePlay = (a: Game, b: Game) => a.moves.length === b.moves.length && a.moves.join(' ') === b.moves.join(' ');

/**
 * Of these games, the ones the library holds under another id, because one of the two files gives no start time (which
 * is part of the id). Found by the link to the game.
 */
async function storedByLink(games: Game[]): Promise<Set<Game>> {
  const byLink = new Map<string, Game[]>();
  for (const g of games) {
    const link = gameLink(g.url);
    if (link) byLink.set(link, [...(byLink.get(link) ?? []), g]);
  }
  const twins = new Set<Game>();
  for (const same of byLink.values())
    same.forEach((g, i) => same.slice(0, i).some((h) => samePlay(g, h)) && twins.add(g));
  const ids = await db.gameFacts
    .where('link')
    .anyOf([...byLink.keys()])
    .primaryKeys();
  for (const old of await db.games.bulkGet(ids))
    for (const g of (old && byLink.get(gameLink(old.url) ?? '')) ?? []) if (samePlay(g, old!)) twins.add(g);
  return twins;
}

/**
 * Starts an import. Its row in the import history is written with the first part and kept up to date, so it is right
 * even when the import is stopped half-way.
 */
export function openImport(kind: ImportKind, opts: Pick<ImportOptions, 'source' | 'usernames'>): ImportSession {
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
  const seen = new Set<string>();
  let unmatched: { id: string; platform: Game['platform']; names: [string, string] }[] = [];
  /** every username list used, to know at the end whether all games were matched with the current one */
  const listsUsed = new Set<string>();
  const names = async () => {
    const list = opts.usernames ?? (await getUsernames());
    listsUsed.add(JSON.stringify(list));
    return list;
  };
  const push = (r: SkippedRow) => {
    if (log.rows.length < MAX_ROWS) log.rows.push(r);
  };
  const save = async () => {
    if (log.id === undefined) log.id = await db.imports.add({ ...log });
    else await db.imports.put({ ...log });
  };

  const addChunk = async (items: ImportItem[]) => {
    // read again for every part: the user can add a name in Settings while a long import runs
    const usernames = await names();
    const batch: { game: Game; label: string }[] = [];
    for (const item of items) {
      try {
        const game = normalizeGame(item.pgn, item.api);
        game.rated ??= item.rated;
        if (seen.has(game.id)) {
          log.duplicates++;
          push({ label: item.label, reason: 'duplicate', detail: 'Repeated within this import' });
          continue;
        }
        seen.add(game.id);
        batch.push({ game: { ...deriveMine(game, usernames), importId: log.id }, label: item.label });
      } catch (e) {
        log.failed++;
        push({
          label: item.label,
          reason: 'failed',
          detail: e instanceof SkipGame ? e.message : `Unexpected error: ${(e as Error).message}`,
        });
      }
    }
    const existing = await db.games.bulkGet(batch.map((b) => b.game.id));
    const twins = await storedByLink(batch.filter((_, k) => !existing[k]).map((b) => b.game));
    const fresh: Game[] = [];
    const casual: Game[] = [];
    batch.forEach((b, k) => {
      const old = existing[k];
      if (old) {
        // stored before the flag was kept
        if (old.rated === undefined && b.game.rated === false) casual.push({ ...old, rated: false });
        log.duplicates++;
        push({ label: b.label, reason: 'duplicate', detail: 'Already in your library' });
        return;
      }
      if (twins.has(b.game)) {
        log.duplicates++;
        push({ label: b.label, reason: 'duplicate', detail: 'Already in your library (same link and moves)' });
        return;
      }
      fresh.push(b.game);
      if (!b.game.myColor)
        unmatched.push({ id: b.game.id, platform: b.game.platform, names: [b.game.white, b.game.black] });
    });
    if (fresh.length) await addGames(db, fresh);
    if (casual.length) await putGames(db, casual);
    log.added += fresh.length;
    log.unmatched = unmatched.length;
  };

  return {
    log,
    async add(items, errors = [], onChunk) {
      for (const detail of errors) push({ label: 'file', reason: 'failed', detail });
      log.failed += errors.length;
      if (log.id === undefined) await save(); // the games carry its id
      for (let i = 0; i < items.length; i += CHUNK) {
        await addChunk(items.slice(i, i + CHUNK));
        await save();
        onChunk?.(Math.min(i + CHUNK, items.length));
      }
    },
    async finish() {
      const usernames = await names();
      if (listsUsed.size > 1) {
        await rederiveGames(db, usernames);
        const now = await db.gameFacts.bulkGet(unmatched.map((u) => u.id));
        unmatched = unmatched.filter((_, i) => !now[i]?.myColor);
        log.unmatched = unmatched.length;
      }
      await save();
      const counts = new Map<string, ImportSummary['suggestions'][number]>();
      for (const { platform, names: both } of unmatched)
        for (const name of both) {
          const key = `${platform}:${name.toLowerCase()}`;
          const cur = counts.get(key) ?? { platform, name, count: 0 };
          cur.count++;
          counts.set(key, cur);
        }
      return { ...log, suggestions: [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 3) };
    },
  };
}

/** Imports raw text (format auto-detected) or games already extracted from files. */
export async function runImport(input: string | Extracted, opts: ImportOptions): Promise<ImportSummary> {
  const { kind, items, errors } = typeof input === 'string' ? extract(input) : input;
  const session = openImport(kind, opts);
  await session.add(items, errors, (done) => opts.onProgress?.(done, items.length, session.log.added));
  return session.finish();
}
