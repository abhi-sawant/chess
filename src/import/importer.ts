import { addGames, gameTables, putGames } from '../db/gameFacts';
import { db, getUsernames, type Game, type ImportLog, type SkippedRow, type UsernameEntry } from '../db/schema';
import { dayLabel, playedAtOf } from './dates';
import { deriveMine } from './deriveMine';
import { extract, type Extracted, type ImportItem, type ImportKind } from './detect';
import { extrasOf, fillGame, mayFill } from './fillGame';
import { gameLink } from './gameLink';
import { identity, parseHeaders, quickId } from './gameTags';
import { importError } from './importError';
import { normalizeGame, SkipGame } from './normalizeGame';
import { rederiveGames } from './rederive';

export interface ImportSummary extends ImportLog {
  /** the games that were already there; capped, and not kept in the import history */
  known: SkippedRow[];
  /** the games it added, also not kept in the history */
  addedIds: string[];
  /** Most common player names among added games that matched none of your usernames. */
  suggestions: { platform: Game['platform']; name: string; count: number }[];
}

export interface ImportOptions {
  source: string;
  usernames?: UsernameEntry[];
  onProgress?: (done: number, total: number, added: number) => void;
  /** a site sync: the games the user deleted stay deleted, and are not mentioned */
  skipDeleted?: boolean;
}

const CHUNK = 200;
const MAX_ROWS = 2000;

/** An import that takes its games in parts, e.g. a sync as they are downloaded. Each part is stored before `add` returns. */
export interface ImportSession {
  /** counts so far */
  readonly log: Readonly<ImportLog>;
  add(items: ImportItem[], errors?: string[], onChunk?: (done: number) => void): Promise<void>;
  /**
   * Matches the games again if the usernames changed meanwhile, and returns the result. `error`: what stopped a sync
   * before its end, which the import history then says.
   */
  finish(error?: string): Promise<ImportSummary>;
}

/** What a stored or waiting game is compared by when its id differs: the same address and the same moves. */
const samePlay = (a: Game, b: Game) => a.moves.length === b.moves.length && a.moves.join(' ') === b.moves.join(' ');

/**
 * Of these games, the ones the library holds under another id, because one of the two files gives no start time (which
 * is part of the id). Found by the link to the game. With the stored copy, or undefined for a repeat among them.
 */
async function storedByLink(games: Game[]): Promise<Map<Game, Game | undefined>> {
  const byLink = new Map<string, Game[]>();
  for (const g of games) {
    const link = gameLink(g.url);
    if (link) byLink.set(link, [...(byLink.get(link) ?? []), g]);
  }
  const twins = new Map<Game, Game | undefined>();
  for (const same of byLink.values())
    same.forEach((g, i) => same.slice(0, i).some((h) => samePlay(g, h)) && twins.set(g, undefined));
  const ids = await db.gameFacts
    .where('link')
    .anyOf([...byLink.keys()])
    .primaryKeys();
  for (const old of await db.games.bulkGet(ids))
    for (const g of (old && byLink.get(gameLink(old.url) ?? '')) ?? []) if (samePlay(g, old!)) twins.set(g, old);
  return twins;
}

/** "Anna vs Ben, 3 May 2024": what a row of the lists of skipped games is called. */
function labelOf(item: ImportItem, h: Record<string, string>): string {
  if (!(h.White ?? item.api?.white?.username)) return item.label;
  const { white, black } = identity(h, item.api);
  const at = playedAtOf(h);
  const day = at.partialDate === 'none' ? '' : `, ${dayLabel(at)}`;
  return `${item.file ? `${item.file}: ` : ''}${white} vs ${black}${day}`;
}

/** One game of the input: with its id only when the library has it, else read in full. */
interface Read {
  item: ImportItem;
  tags: Record<string, string>;
  id: string;
  game?: Game;
}

/** Which of these ids are stored games, from the keys alone. */
const keysOf = async (ids: string[]) => new Set(await db.games.where('id').anyOf(ids).primaryKeys());

/** The new games that the user deleted before, by id or by the link to the game. */
async function deletedAmong(games: Game[]): Promise<Set<Game>> {
  const links = games.flatMap((g) => gameLink(g.url) ?? []);
  const [byId, byLink] = await Promise.all([
    db.deletedGames.bulkGet(games.map((g) => g.id)),
    db.deletedGames.where('link').anyOf(links).toArray(),
  ]);
  const gone = new Set(byLink.map((d) => d.link));
  return new Set(games.filter((g, i) => byId[i] || gone.has(gameLink(g.url) ?? '-')));
}

/** The stored games that lack something the new copies have, completed. */
async function fill(batch: Read[], stored: Set<string>, twins: Map<Game, Game | undefined>): Promise<Game[]> {
  const same = batch.filter((b) => stored.has(b.id));
  const facts = await db.gameFacts.bulkGet(same.map((b) => b.id));
  const richer = same
    .map((b) => ({ id: b.id, extras: extrasOf(b.item, b.tags) }))
    .filter(({ extras }, i) => facts[i] && mayFill(facts[i], extras));
  const olds = await db.games.bulkGet(richer.map((r) => r.id));
  const out = olds.map((old, i) => old && fillGame(old, richer[i].extras));
  for (const b of batch) {
    const old = b.game && twins.get(b.game);
    if (old) out.push(fillGame(old, extrasOf(b.item, b.tags)));
  }
  return out.filter((g) => g !== undefined);
}

/**
 * Starts an import. Its row in the import history is written with the first part and kept up to date, so it is right
 * even when the import is stopped half-way.
 */
export function openImport(kind: ImportKind, opts: Omit<ImportOptions, 'onProgress'>): ImportSession {
  const log: ImportLog = {
    at: new Date().toISOString(),
    source: opts.source,
    kind,
    added: 0,
    duplicates: 0,
    failed: 0,
    unmatched: 0,
    rows: [],
    finished: false,
  };
  const known: SkippedRow[] = [];
  const addedIds: string[] = [];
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
    const list = r.reason === 'duplicate' ? known : log.rows;
    if (list.length < MAX_ROWS) list.push(r);
  };
  const save = async () => {
    if (log.id === undefined) log.id = await db.imports.add({ ...log });
    else await db.imports.put({ ...log });
  };

  const addChunk = async (items: ImportItem[]) => {
    // read again for every part: the user can add a name in Settings while a long import runs
    const usernames = await names();
    const quick = items.map((item) => {
      const tags = parseHeaders(item.pgn);
      return { item, tags, id: quickId(item.pgn, tags, item.api) };
    });
    // the games already here are found by id alone; only the others are replayed
    const here = await keysOf(quick.flatMap((q) => q.id ?? []));
    const batch: Read[] = [];
    for (const { item, tags, id } of quick) {
      try {
        const read: Read = { item, tags, id: id ?? '' };
        if (!id || !here.has(id)) {
          const game = normalizeGame(item.pgn, item.api);
          game.rated ??= item.rated;
          if (item.endedAt) game.endedAt = item.endedAt;
          read.id = game.id;
          read.game = { ...deriveMine(game, usernames), importId: log.id };
        }
        if (seen.has(read.id)) {
          log.duplicates++;
          push({ label: labelOf(item, tags), reason: 'duplicate', detail: 'Repeated within this import' });
          continue;
        }
        seen.add(read.id);
        batch.push(read);
      } catch (e) {
        const reason = e instanceof SkipGame && !e.unreadable ? 'skipped' : 'failed';
        if (reason === 'failed') log.failed++;
        else log.skipped = (log.skipped ?? 0) + 1;
        const detail = e instanceof SkipGame ? e.message : 'The game could not be read';
        push({ label: labelOf(item, tags), reason, detail });
      }
    }

    // Looking and writing are one transaction, so the same game can't be added by another import in between.
    const { fresh, twins, deleted, updated } = await db.transaction('rw', gameTables(db), async () => {
      const stored = await keysOf(batch.map((b) => b.id));
      const missing = batch.filter((b) => b.game && !stored.has(b.id));
      const twins = await storedByLink(missing.map((b) => b.game!));
      const deleted = opts.skipDeleted ? await deletedAmong(missing.map((b) => b.game!)) : new Set<Game>();
      const fresh = missing.filter((b) => !twins.has(b.game!) && !deleted.has(b.game!));
      const filled = await fill(batch, stored, twins);
      if (fresh.length)
        await addGames(
          db,
          fresh.map((b) => b.game!),
        );
      if (filled.length)
        await putGames(
          db,
          filled.map((g) => deriveMine(g, usernames)),
        );
      return { fresh, twins, deleted, updated: filled.length };
    });

    const added = new Set(fresh);
    for (const b of batch) {
      if (added.has(b)) {
        const g = b.game!;
        addedIds.push(g.id);
        if (!g.myColor) unmatched.push({ id: g.id, platform: g.platform, names: [g.white, g.black] });
        continue;
      }
      if (b.game && deleted.has(b.game)) continue;
      log.duplicates++;
      const how = b.game && twins.has(b.game) ? ' (same link and moves)' : '';
      push({ label: labelOf(b.item, b.tags), reason: 'duplicate', detail: `Already in your library${how}` });
    }
    log.added += fresh.length;
    if (updated) log.updated = (log.updated ?? 0) + updated;
    log.unmatched = unmatched.length;
  };

  return {
    log,
    async add(items, errors = [], onChunk) {
      for (const detail of errors) push({ label: 'File', reason: 'failed', detail });
      log.failed += errors.length;
      if (log.id === undefined) await save(); // the games carry its id
      try {
        for (let i = 0; i < items.length; i += CHUNK) {
          await addChunk(items.slice(i, i + CHUNK));
          await save();
          onChunk?.(Math.min(i + CHUNK, items.length));
        }
      } catch (e) {
        // the history tells what was added before it broke, if the browser can still store that
        log.error = importError(e);
        await save().catch(() => {});
        throw e;
      }
    },
    async finish(error) {
      const usernames = await names();
      if (listsUsed.size > 1) {
        await rederiveGames(db, usernames);
        const now = await db.gameFacts.bulkGet(unmatched.map((u) => u.id));
        unmatched = unmatched.filter((_, i) => !now[i]?.myColor);
        log.unmatched = unmatched.length;
      }
      log.finished = !error;
      if (error) log.error = error;
      await save();
      const counts = new Map<string, ImportSummary['suggestions'][number]>();
      for (const { platform, names: both } of unmatched)
        for (const name of both) {
          const key = `${platform}:${name.toLowerCase()}`;
          const cur = counts.get(key) ?? { platform, name, count: 0 };
          cur.count++;
          counts.set(key, cur);
        }
      return {
        ...log,
        known,
        addedIds,
        suggestions: [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 3),
      };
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
