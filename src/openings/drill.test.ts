import { describe, expect, it } from 'vitest';
import {
  carriedMisses,
  dueLabel,
  errorsOf,
  gradeOf,
  isDue,
  practiceDone,
  practiceFen,
  reply,
  schedule,
  showMove,
  sideMoves,
  startPractice,
  tryMove,
  userMoves,
  userTurn,
} from './drill';
import { foldOldCard, isOldDrillId, withSideId } from './drillCard';

const ITALIAN = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'];

describe('practice', () => {
  it('lets the user play their side and replies with the line', () => {
    let p = startPractice(ITALIAN, 'white');
    expect(userTurn(p)).toBe(true);
    expect(userMoves(p)).toBe(3);
    p = tryMove(p, 'e2e4').p;
    expect(userTurn(p)).toBe(false);
    p = reply(p);
    expect(p.ply).toBe(2);
    expect(practiceFen(p)).toBe(p.moves[1].fen);
    // a reply on the user's turn does nothing
    expect(reply(p)).toBe(p);
  });

  it('starts with the other side to move when the user plays Black', () => {
    const p = startPractice(ITALIAN, 'black');
    expect(userTurn(p)).toBe(false);
    expect(userTurn(reply(p))).toBe(true);
  });

  it('counts a mistake once per move, however many wrong tries', () => {
    let p = startPractice(ITALIAN, 'white');
    let r = tryMove(p, 'd2d4');
    expect(r.right).toBe(false);
    p = tryMove(r.p, 'c2c4').p;
    expect(errorsOf(p)).toBe(1);
    expect(p.misses).toBe(2);
    expect(p.ply).toBe(0);
    p = showMove(p);
    expect(errorsOf(p)).toBe(1);
    r = tryMove(p, 'e2e4');
    expect(r.right).toBe(true);
    expect(r.p.misses).toBe(0);
    // a shown move counts too
    expect(errorsOf(showMove(reply(r.p)))).toBe(2);
  });

  it('takes back another book move without counting it', () => {
    const p = startPractice(ITALIAN, 'white');
    const r = tryMove(p, 'd2d4', new Set(['e2e4', 'd2d4']));
    expect(r).toMatchObject({ right: false, p: { other: 'd2d4', ply: 0, misses: 0 } });
    expect(errorsOf(r.p)).toBe(0);
    // a move the book doesn't have still counts, and the note goes away
    const bad = tryMove(r.p, 'a2a4', new Set(['e2e4', 'd2d4'])).p;
    expect(errorsOf(bad)).toBe(1);
    expect(bad.other).toBeUndefined();
    expect(tryMove(r.p, 'e2e4').p.other).toBeUndefined();
  });

  it('keeps the mistakes over a restart, each move once', () => {
    const first = tryMove(startPractice(ITALIAN, 'white'), 'd2d4').p;
    let p = startPractice(ITALIAN, 'white', { missed: first.missed });
    expect(errorsOf(p)).toBe(1);
    p = tryMove(p, 'd2d4').p;
    expect(errorsOf(p)).toBe(1);
    for (const u of ['e2e4', 'g1f3', 'f1c4']) p = reply(tryMove(p, u).p);
    expect(practiceDone(p)).toBe(true);
    expect(errorsOf(p)).toBe(1);
  });

  it('shows every move of a guided run and counts nothing', () => {
    let p = startPractice(ITALIAN, 'white', { guided: true });
    expect(p.shown).toBe(true);
    p = tryMove(p, 'd2d4').p;
    p = reply(tryMove(p, 'e2e4').p);
    expect(p.shown).toBe(true);
    expect(errorsOf(p)).toBe(0);
  });

  it('finishes at the end of the line', () => {
    let p = startPractice(ITALIAN, 'white');
    for (const u of ['e2e4', 'g1f3', 'f1c4']) p = reply(tryMove(p, u).p);
    expect(practiceDone(p)).toBe(true);
    expect(errorsOf(p)).toBe(0);
  });
});

describe('spaced repetition', () => {
  const line = { slug: 'italian-game', name: 'Italian Game', sans: ITALIAN, side: 'white' as const };
  const now = new Date('2026-12-21T12:00:00Z');
  const day = 86_400_000;

  it('keeps the mistakes of an unfinished run over another look at the moves', () => {
    const run = tryMove(startPractice(ITALIAN, 'white'), 'd2d4').p;
    let look = startPractice(ITALIAN, 'white', { guided: true, missed: carriedMisses(run) });
    while (!practiceDone(look)) look = userTurn(look) ? tryMove(look, look.moves[look.ply].uci).p : reply(look);
    expect(carriedMisses(look)).toEqual([0]);
    let last = startPractice(ITALIAN, 'white', { missed: carriedMisses(look) });
    while (!practiceDone(last)) last = userTurn(last) ? tryMove(last, last.moves[last.ply].uci).p : reply(last);
    expect(errorsOf(last)).toBe(1);
    expect(carriedMisses(last)).toEqual([]);
  });

  it('grades by the share of moves missed', () => {
    expect([0, 1, 2, 3].map((e) => gradeOf(e, 8))).toEqual(['good', 'hard', 'hard', 'again']);
    // one mistake in a short line: too little of it was known
    expect(gradeOf(1, 3)).toBe('again');
  });

  it('keeps a card for each side', () => {
    const white = schedule(undefined, line, 0, now);
    const black = schedule(undefined, { ...line, side: 'black' }, 0, now);
    expect(white.id).not.toBe(black.id);
  });

  it('a mistake halves the wait and ends the clean streak', () => {
    const long = { ...line, sans: [...ITALIAN, 'Bc5', 'c3', 'Nf6'] };
    let card = schedule(undefined, long, 0, now);
    for (let i = 0; i < 2; i++) card = schedule(card, long, 0, new Date(card.due));
    expect(card.interval).toBeGreaterThan(6);
    const hard = schedule(card, long, 1, new Date(card.due));
    expect(hard).toMatchObject({ interval: Math.floor(card.interval / 2), reps: 0, lapses: 0 });
    // the wait grows from there again, not from the start
    const next = schedule(hard, long, 0, new Date(hard.due));
    expect(next.interval).toBeGreaterThan(hard.interval);
    expect(next.reps).toBe(1);
    // an early run with a mistake leaves the date but isn't clean either
    const early = schedule(next, long, 1, new Date(hard.due));
    expect(early).toMatchObject({ due: next.due, interval: next.interval, reps: 0 });
  });

  it('spaces clean runs further and further apart', () => {
    const a = schedule(undefined, line, 0, now);
    expect(a.id).toBe('italian-game|white|e4 e5 Nf3 Nc6 Bc4');
    expect(a.interval).toBe(1);
    const b = schedule(a, line, 0, new Date(a.due));
    expect(b.interval).toBe(3);
    const c = schedule(b, line, 0, new Date(b.due));
    expect(c.interval).toBe(Math.round(3 * b.ease));
    const at = new Date(b.due);
    expect(c.due).toBe(new Date(at.getFullYear(), at.getMonth(), at.getDate() + c.interval).toISOString());
  });

  it('never waits longer than the cap', () => {
    let card = schedule(undefined, line, 0, now);
    for (let i = 0; i < 12; i++) card = schedule(card, line, 0, new Date(card.due));
    expect(card.interval).toBe(90);
  });

  it('repeating a line in one sitting does not move its review', () => {
    const first = schedule(undefined, line, 0, now);
    let card = first;
    for (let i = 1; i <= 6; i++) card = schedule(card, line, 0, new Date(now.getTime() + i * 60_000));
    expect(card).toMatchObject({ due: first.due, interval: 1, reps: 1, ease: first.ease });
    // the run itself is recorded
    expect(card.lastAt > first.lastAt).toBe(true);
    // one mistake in an early run of a longer line doesn't move it either
    const long = { ...line, sans: [...ITALIAN, 'Bc5', 'c3', 'Nf6'] };
    expect(schedule({ ...card, sans: long.sans }, long, 1, new Date(now.getTime() + 3_600_000)).due).toBe(first.due);
  });

  it('a failed early run brings the review forward, once', () => {
    const a = schedule(undefined, line, 0, now);
    const b = schedule(a, line, 0, new Date(a.due));
    const at = new Date(new Date(a.due).getTime() + day);
    const failed = schedule(b, line, 3, at);
    expect(failed.due < b.due).toBe(true);
    expect(dueLabel(failed, at)).toBe('in 10 min');
    expect(failed).toMatchObject({ reps: 0, interval: 0, lapses: 1 });
    const again = schedule(failed, line, 3, new Date(at.getTime() + 60_000));
    expect(again).toMatchObject({ due: failed.due, lapses: 1, ease: failed.ease });
    // never later than it already was
    const soon = new Date(new Date(b.due).getTime() - 60_000);
    expect(schedule(b, line, 3, soon).due).toBe(b.due);
  });

  it('brings a line back soon after mistakes', () => {
    const b = { ...schedule(undefined, line, 0, now), reps: 2, interval: 3, due: now.toISOString() };
    const again = schedule(b, line, 3, now);
    expect(again.reps).toBe(0);
    expect(again.lapses).toBe(1);
    expect(isDue(again, now)).toBe(false);
    expect(isDue(again, new Date(now.getTime() + 11 * 60_000))).toBe(true);
    expect(dueLabel(again, now)).toBe('in 10 min');
  });

  it('is due from the start of the day, not from the minute it was practised', () => {
    const evening = new Date(2026, 11, 21, 21, 30);
    const card = schedule(undefined, line, 0, evening);
    expect(card.due).toBe(new Date(2026, 11, 22).toISOString());
    expect(isDue(card, new Date(2026, 11, 21, 23, 59))).toBe(false);
    expect(isDue(card, new Date(2026, 11, 22, 7))).toBe(true);
    expect(dueLabel(card, evening)).toBe('tomorrow');
    expect(dueLabel({ interval: 3, due: new Date(2026, 11, 24).toISOString() }, evening)).toBe('in 3 days');
    // a card from before, due at the minute
    expect(dueLabel({ interval: 3, due: new Date(2026, 11, 21, 23).toISOString() }, evening)).toBe('later today');
  });

  it('knows a side without moves', () => {
    expect([sideMoves(['Nh3'], 'white'), sideMoves(['Nh3'], 'black')]).toEqual([1, 0]);
    expect(userMoves(startPractice(['Nh3'], 'black'))).toBe(0);
    expect([sideMoves(ITALIAN, 'white'), sideMoves(ITALIAN, 'black')]).toEqual([3, 2]);
  });
});

describe('one card for each side', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  const line = { slug: 'italian-game', name: 'Italian Game', sans: ITALIAN, side: 'black' as const };
  const card = schedule(undefined, line, 0, now);
  const old = { ...card, id: 'italian-game|e4 e5 Nf3 Nc6 Bc4' };

  it('tells old ids from new ones', () => {
    expect(isOldDrillId(old.id)).toBe(true);
    expect(isOldDrillId(card.id)).toBe(false);
    expect(withSideId(old)).toEqual(card);
    expect(withSideId(card)).toBe(card);
  });

  it('folds a card of an older app into the one of its side', () => {
    expect(foldOldCard(undefined, old)).toEqual(card);
    const mine = { ...card, interval: 20, reps: 4, due: '2027-01-10T00:00:00Z' };
    expect(foldOldCard(mine, old)).toBe(mine);
    const later = '2026-12-25T00:00:00.000Z';
    // practised there later, from an outdated copy: the progress here stays
    expect(foldOldCard(mine, { ...old, interval: 3, reps: 2, updatedAt: later, lastAt: later })).toEqual({
      ...mine,
      updatedAt: later,
      lastAt: later,
    });
    // failed there later: that counts
    expect(foldOldCard(mine, { ...old, interval: 0, reps: 0, updatedAt: later })).toMatchObject({
      id: card.id,
      interval: 0,
    });
    expect(foldOldCard(mine, { ...old, interval: 40, updatedAt: later }).interval).toBe(40);
  });
});
