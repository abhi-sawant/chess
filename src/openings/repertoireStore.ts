import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import type { GameFact } from '../db/gameFacts';
import { db, type ChessDB, type RepertoireMove } from '../db/schema';
import { useGameFacts } from '../db/useGameFacts';
import { chosenBy, openingMoves, type Chosen, type Side } from './repertoire';

/** Reading and changing the repertoire. Each change gives back what undoes it. */

type Undo = () => Promise<unknown>;

/** Puts the rows as they were before a change. Stamped again: the change may have been synced, and the later one wins. */
const putBack = (store: ChessDB, before: RepertoireMove[], added: string[]) => () =>
  store.transaction('rw', store.repertoire, async () => {
    const updatedAt = new Date().toISOString();
    await store.repertoire.bulkDelete(added);
    await store.repertoire.bulkPut(before.map((r) => ({ ...r, updatedAt })));
  });

/** Adds these moves; one for a position that has a move takes its place. */
export function putMoves(rows: RepertoireMove[], store: ChessDB = db): Promise<Undo> {
  return store.transaction('rw', store.repertoire, async () => {
    const ids = rows.map((r) => r.id);
    const before = (await store.repertoire.bulkGet(ids)).filter((r) => !!r);
    await store.repertoire.bulkPut(rows);
    const had = new Set(before.map((r) => r.id));
    return putBack(
      store,
      before,
      ids.filter((id) => !had.has(id)),
    );
  });
}

export function removeMoves(ids: string[], store: ChessDB = db): Promise<Undo> {
  return store.transaction('rw', store.repertoire, async () => {
    const before = (await store.repertoire.bulkGet(ids)).filter((r) => !!r);
    await store.repertoire.bulkDelete(ids);
    return putBack(store, before, []);
  });
}

export const clearSide = async (side: Side, store: ChessDB = db): Promise<Undo> =>
  removeMoves(await store.repertoire.where('side').equals(side).primaryKeys(), store);

/** One side's moves by position; undefined until they are read. */
export function useRepertoire(side: Side): Chosen | undefined {
  const read = useLiveQuery(
    async () => ({ side, chosen: chosenBy(await db.repertoire.where('side').equals(side).toArray(), side) }),
    [side],
  );
  return read?.side === side ? read.chosen : undefined;
}

export type MyOpenings = Record<Side, string[]>;
const PAGE = 500;

/** The first moves of every game of the user's, by the side they had. */
export async function readMyOpenings(store: ChessDB = db): Promise<MyOpenings> {
  const out: MyOpenings = { white: [], black: [] };
  let last = '';
  for (;;) {
    const page = await store.games.where('id').above(last).limit(PAGE).toArray();
    for (const g of page) if (g.myColor && g.moves.length) out[g.myColor].push(openingMoves(g.moves));
    if (page.length < PAGE) return out;
    last = page[page.length - 1].id;
  }
}

/** Read again only when the user's games change: the facts are a new array after every review as well. */
let cache: { key: string; games: Promise<MyOpenings> } | undefined;
const keyOf = (facts: readonly GameFact[]) => {
  let white = 0;
  let black = 0;
  for (const f of facts)
    if (f.myColor === 'white') white++;
    else if (f.myColor === 'black') black++;
  return `${white}|${black}|${facts.at(-1)?.id}`;
};

export function useMyOpenings(): MyOpenings | undefined {
  const facts = useGameFacts();
  const key = useMemo(() => facts && keyOf(facts), [facts]);
  const [games, setGames] = useState<MyOpenings>();
  useEffect(() => {
    if (!key) return;
    if (cache?.key !== key) cache = { key, games: readMyOpenings() };
    let stale = false;
    cache.games.then(
      (g) => !stale && setGames(g),
      () => (cache = undefined),
    );
    return () => {
      stale = true;
    };
  }, [key]);
  return games;
}
