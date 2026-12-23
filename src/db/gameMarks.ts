import type { ChessDB, GameMark } from './schema';

/** Is there anything in it? A game without a star and a lesson has no row. */
const isEmpty = (m: Pick<GameMark, 'star' | 'note'>) => !m.star && !m.note.trim();

/** Stars a game or writes its lesson. A row with neither is deleted, and nothing stays for a deleted game. */
export async function saveMark(
  db: ChessDB,
  gameId: string,
  change: Partial<Pick<GameMark, 'star' | 'note'>>,
): Promise<void> {
  await db.transaction('rw', db.gameMarks, async () => {
    const old = await db.gameMarks.get(gameId);
    const next = { star: old?.star ?? false, note: old?.note ?? '', ...change };
    if (next.star === !!old?.star && next.note === (old?.note ?? '')) return;
    if (isEmpty(next)) return void (await db.gameMarks.delete(gameId));
    // always later than before, also within a millisecond: the sync tells changes apart by it
    const at = Math.max(Date.now(), old ? Date.parse(old.updatedAt) + 1 : 0);
    await db.gameMarks.put({ gameId, ...next, updatedAt: new Date(at).toISOString() });
  });
  // Checked after the write, not in one transaction with it: that would wait while an import or the background work
  // after an update holds `games`, and a page closed meanwhile would lose what was written
  if (!(await db.games.where('id').equals(gameId).count())) await db.gameMarks.delete(gameId);
}

/**
 * Two devices changed the same game's row since they last agreed: the newer lesson wins, but a star or a lesson that
 * only one of them has is never lost.
 */
export function mergeMarks(local: GameMark, remote: GameMark): 'local' | 'remote' | { merged: GameMark } {
  const [newer, older] = remote.updatedAt >= local.updatedAt ? [remote, local] : [local, remote];
  const star = newer.star || older.star;
  const note = newer.note.trim() ? newer.note : older.note;
  if (star === newer.star && note === newer.note) return newer === remote ? 'remote' : 'local';
  const updatedAt = new Date(Date.parse(newer.updatedAt) + 1).toISOString();
  return { merged: { ...newer, star, note, updatedAt } };
}
