import { expect, it } from 'vitest';
import { resendIn } from './signInDraft';

it('another code can be asked for 30 s after the last one, or at once when none was sent here', () => {
  expect(resendIn(undefined, 5000)).toBe(0);
  expect(resendIn(1000, 1000)).toBe(30);
  expect(resendIn(1000, 30_500)).toBe(1);
  expect(resendIn(1000, 31_000)).toBe(0);
});
