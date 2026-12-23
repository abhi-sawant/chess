import { expect, it } from 'vitest';
import { diagnosticsText, type Diagnostics } from './diagnostics';

const base: Diagnostics = {
  version: '3.0.0',
  at: '2026-12-23T10:00:00.000Z',
  browser: 'Test/1',
  app: { installed: false, offline: true },
  device: { threads: 12 },
  space: { used: 50 * 1048576, quota: 1000 * 1048576, kept: true },
  engine: { id: 'lite', depth: 16, mode: 'maximum', pool: 11, starts: 'yes', threads: true, full: false },
  sync: { state: 'error', error: 'No room for me@example.com.' },
  dbVersion: 20,
  rows: { games: 2423, reviews: 100 },
  errors: [],
};

it('says what is stored and how the app runs', () => {
  const text = diagnosticsText(base);
  expect(text).toContain('Chess Stats 3.0.0\n');
  expect(text).toContain('Space used: 50 MB of 1000 MB, protected: yes');
  expect(text).toContain('  games: 2423\n  reviews: 100');
  expect(text).toContain('Sync: error, No room for <email>.');
  expect(text).toContain('Last errors: none');
});

it('hides the user’s names in errors', () => {
  const errors = [{ at: 'T', n: 2, page: 'games', text: 'Error: No user "My.Name" (my.name)', frames: ['f a.js:1:2'] }];
  const text = diagnosticsText({ ...base, errors }, ['my.name', '']);
  expect(text).toContain('  T on games (2 times): Error: No user "<name>" (<name>)\n    f a.js:1:2');
});
