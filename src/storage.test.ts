import { describe, expect, it } from 'vitest';
import { storageBlocked } from './storage';

const win = (localStorage: () => unknown, indexedDB: () => unknown) =>
  Object.defineProperties({}, { localStorage: { get: localStorage }, indexedDB: { get: indexedDB } }) as Window;
const denied = () => {
  throw new Error('SecurityError');
};

describe('storageBlocked', () => {
  it('is false when both can be read', () => {
    expect(
      storageBlocked(
        win(
          () => ({ length: 0 }),
          () => ({}),
        ),
      ),
    ).toBe(false);
  });
  it('is true when reading either throws, or IndexedDB is missing', () => {
    expect(storageBlocked(win(denied, () => ({})))).toBe(true);
    expect(storageBlocked(win(() => ({ length: 0 }), denied))).toBe(true);
    expect(
      storageBlocked(
        win(
          () => ({ length: 0 }),
          () => undefined,
        ),
      ),
    ).toBe(true);
  });
});
