import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { loadCourses, openingData } from '../openings/courses';
import type { BookLeave, MyExplorerResult, PositionCall } from './answers';

// The page's side of positions.worker.ts.

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
}

let worker: Worker | undefined;
let asked = 0;
const pending = new Map<number, Pending>();
let book: Promise<void> | undefined;

function start(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./positions.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e: MessageEvent<{ n: number; result?: unknown; error?: string }>) => {
    const p = pending.get(e.data.n);
    pending.delete(e.data.n);
    if (e.data.error !== undefined) p?.reject(new Error(e.data.error));
    else p?.resolve(e.data.result);
  };
  // it failed to load or crashed: fail what is waiting, and start a new one on the next call
  w.onerror = () => {
    w.terminate();
    worker = undefined;
    book = undefined;
    for (const p of pending.values()) p.reject(new Error('Your games could not be searched. Reload the page.'));
    pending.clear();
  };
  return (worker = w);
}

let inPlace: Promise<(call: PositionCall) => Promise<unknown>> | undefined;

function ask<T>(call: PositionCall): Promise<T> {
  if (typeof Worker === 'undefined') {
    inPlace ??= import('./answers').then((m) => m.createAnswers(db));
    return inPlace.then((answer) => answer(call) as Promise<T>);
  }
  return new Promise<T>((resolve, reject) => {
    const n = ++asked;
    pending.set(n, { resolve: resolve as (v: unknown) => void, reject });
    start().postMessage({ ...call, n });
  });
}

/** Your games at a position by any move order, and what was played next. */
export const exploreMine = (fen: string, sans?: string[], color?: 'white' | 'black') =>
  ask<MyExplorerResult>({ op: 'explore', fen, sans, color });

/** The ids of the games that went through a position in their first 15 moves. */
export const gamesWithPosition = (fen: string) => ask<string[]>({ op: 'games', fen });

async function sendBook() {
  const lines = (await loadCourses()).flatMap((c) => c.lines.map((l) => l.sans));
  await ask<void>({ op: 'book', book: { lines, played: Object.keys(openingData().played) } });
}
/** Where these games left the opening book (`bookStats` sums them up). */
export async function bookLeaves(ids: string[]): Promise<BookLeave[]> {
  book ??= sendBook().catch((e: unknown) => {
    book = undefined;
    throw e;
  });
  await book;
  return ask<BookLeave[]>({ op: 'leaves', ids });
}

/** Changes whenever the index does; a live query that reads it runs again then. */
export const indexStamp = async () => (await db.positions.toCollection().primaryKeys()).join();
export const useIndexStamp = () => useLiveQuery(indexStamp, []);

/** Wait this long after games change (an import, a sync) before indexing them. */
const AFTER_CHANGE_MS = 4000;
const START_MS = 5000;

let started = false;

/** Keeps the index in step with the games: on start, and after games are added or deleted. Singleton. */
export function startPositionIndex() {
  if (started || typeof Worker === 'undefined') return;
  started = true;
  let running = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    timer = null;
    if (running) {
      again = true;
      return;
    }
    running = true;
    ask({ op: 'fill' })
      .catch((e: unknown) => console.error('Indexing the positions failed', e))
      .finally(() => {
        running = false;
        if (!again) return;
        again = false;
        schedule(AFTER_CHANGE_MS);
      });
  };
  const schedule = (ms: number) => {
    timer ??= setTimeout(run, ms);
  };
  Dexie.on('storagemutated', (parts) => {
    if (Object.keys(parts).some((k) => k.startsWith(`idb://${db.name}/games/`))) schedule(AFTER_CHANGE_MS);
  });
  schedule(START_MS);
}
