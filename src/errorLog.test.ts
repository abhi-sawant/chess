import { expect, it } from 'vitest';
import { addError, framesOf, withoutPersonal, type LoggedError } from './errorLog';

it('withoutPersonal takes out who and which game', () => {
  const clean = (s: string) => withoutPersonal(s);
  expect(clean('GET https://api.chess.com/pub/player/some_name/games failed')).toBe(
    'GET https://api.chess.com/… failed',
  );
  expect(clean('Code for me.too+x@mail.example.com expired')).toBe('Code for <email> expired');
  expect(clean('Bearer 0123456789abcdef0123456789abcdef')).toBe('Bearer <id>');
  expect(clean('No piece in rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1!')).toBe(
    'No piece in <position>!',
  );
  expect(clean('Error: Invalid move: {"from":"e2","to":"e5"}')).toBe('Error: Invalid move: …');
  expect(clean('Error: Invalid move: Nf3')).toBe('Error: Invalid move: …');
  expect(clean('Bad tag [White "some_name"] here')).toBe('Bad tag <tag> here');
  expect(clean("TypeError: Cannot read properties of undefined (reading 'plies')")).toBe(
    "TypeError: Cannot read properties of undefined (reading 'plies')",
  );
});

it('a very long message is cut before it is searched', () => {
  const start = performance.now();
  for (const s of ['a'.repeat(200_000), 'ab.c'.repeat(50_000), 'https://'.repeat(25_000)]) {
    expect(withoutPersonal(s).length).toBeLessThanOrEqual(300);
    expect(framesOf(`Error: ${s}\n    at judge (https://host/assets/a.js:10:20)`)).toEqual(['judge a.js:10:20']);
  }
  expect(performance.now() - start).toBeLessThan(1000); // minutes without it
});

it('framesOf keeps function, file and place', () => {
  expect(
    framesOf(
      'Error: x\n    at judge (https://host/assets/index-a1.js:10:20)\n    at https://host/src/a.ts?t=99:3:4\n    at async Foo.bar (blob:https://host/123:1:2)\nrun@http://localhost/b.js:5:6',
    ),
  ).toEqual(['judge index-a1.js:10:20', 'a.ts:3:4', 'async Foo.bar 123:1:2']);
  expect(framesOf('run@http://localhost/b.js:5:6')).toEqual(['run b.js:5:6']);
  expect(framesOf(undefined)).toEqual([]);
});

it('addError counts a repeated error once and keeps ten', () => {
  const e = (text: string, at = 'a') => ({ at, page: 'games', text, frames: [] });
  let list: LoggedError[] = addError([], e('x'));
  list = addError(list, e('x', 'b'));
  expect(list).toEqual([{ ...e('x', 'b'), n: 2 }]);
  for (let i = 0; i < 12; i++) list = addError(list, e(`y${i}`));
  expect(list).toHaveLength(10);
  expect(list[0].text).toBe('y11');
});
