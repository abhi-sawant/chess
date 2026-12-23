import { describe, expect, it } from 'vitest';
import {
  dueLabel,
  gradeOf,
  isDue,
  practiceDone,
  practiceFen,
  reply,
  schedule,
  showMove,
  startPractice,
  tryMove,
  userMoves,
  userTurn,
} from './drill';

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
    expect(p.errors).toBe(1);
    expect(p.misses).toBe(2);
    expect(p.ply).toBe(0);
    p = showMove(p);
    expect(p.errors).toBe(1);
    r = tryMove(p, 'e2e4');
    expect(r.right).toBe(true);
    expect(r.p.misses).toBe(0);
    // a shown move counts too
    expect(showMove(reply(r.p)).errors).toBe(2);
  });

  it('finishes at the end of the line', () => {
    let p = startPractice(ITALIAN, 'white');
    for (const u of ['e2e4', 'g1f3', 'f1c4']) p = reply(tryMove(p, u).p);
    expect(practiceDone(p)).toBe(true);
    expect(p.errors).toBe(0);
  });
});

describe('spaced repetition', () => {
  const line = { slug: 'italian-game', name: 'Italian Game', sans: ITALIAN, side: 'white' as const };
  const now = new Date('2026-12-21T12:00:00Z');
  const day = 86_400_000;

  it('grades by mistakes', () => {
    expect([0, 1, 2, 5].map(gradeOf)).toEqual(['good', 'hard', 'again', 'again']);
  });

  it('spaces clean runs further and further apart', () => {
    const a = schedule(undefined, line, 0, now);
    expect(a.id).toBe('italian-game|e4 e5 Nf3 Nc6 Bc4');
    expect(a.interval).toBe(1);
    const b = schedule(a, line, 0, new Date(a.due));
    expect(b.interval).toBe(3);
    const c = schedule(b, line, 0, new Date(b.due));
    expect(c.interval).toBe(Math.round(3 * b.ease));
    expect(new Date(c.due).getTime() - new Date(b.due).getTime()).toBe(c.interval * day);
  });

  it('never waits longer than the cap', () => {
    let card = schedule(undefined, line, 0, now);
    for (let i = 0; i < 12; i++) card = schedule(card, line, 0, new Date(card.due));
    expect(card.interval).toBe(90);
    expect(schedule(card, line, 1, new Date(card.due)).interval).toBe(90);
  });

  it('repeating a line in one sitting does not move its review', () => {
    const first = schedule(undefined, line, 0, now);
    let card = first;
    for (let i = 1; i <= 6; i++) card = schedule(card, line, 0, new Date(now.getTime() + i * 60_000));
    expect(card).toMatchObject({ due: first.due, interval: 1, reps: 1, ease: first.ease });
    // the run itself is recorded
    expect(card.lastAt > first.lastAt).toBe(true);
    // one mistake in an early run doesn't move it either
    expect(schedule(card, line, 1, new Date(now.getTime() + 3_600_000)).due).toBe(first.due);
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
    const hard = schedule(b, line, 1, now);
    expect(hard.interval).toBe(4);
    expect(hard.ease).toBeLessThan(b.ease);
    const again = schedule(b, line, 3, now);
    expect(again.reps).toBe(0);
    expect(again.lapses).toBe(1);
    expect(isDue(again, now)).toBe(false);
    expect(isDue(again, new Date(now.getTime() + 11 * 60_000))).toBe(true);
    expect(dueLabel(again, now)).toBe('in 10 min');
    expect(dueLabel({ due: new Date(now.getTime() + 3 * day).toISOString() }, now)).toBe('in 3 days');
    expect(dueLabel({ due: new Date(now.getTime() + day - 5000).toISOString() }, now)).toBe('in 1 day');
  });
});
