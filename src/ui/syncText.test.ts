import { describe, expect, it } from 'vitest';
import { describeKinds, syncLine } from './syncText';

describe('syncLine', () => {
  const lastSyncedAt = new Date(Date.now() - 2 * 3_600_000).toISOString();
  it('stays calm offline and keeps the last sync', () => {
    expect(syncLine({ state: 'offline', lastSyncedAt }, false)).toBe('Offline, last synced 2 h ago, will retry');
    expect(syncLine({ state: 'offline' }, true)).toBe('The sync server can’t be reached, not synced yet, will retry');
  });
  it('says what failed, and when it last worked', () => {
    expect(syncLine({ state: 'error', error: 'Your cloud storage is full.', lastSyncedAt }, true)).toBe(
      'Sync failed: Your cloud storage is full, last synced 2 h ago',
    );
    expect(syncLine({ state: 'idle', lastSyncedAt, rejected: {} }, true)).toBe('Last synced 2 h ago');
    expect(syncLine({ state: 'idle', lastSyncedAt, rejected: { review: 1 } }, true)).toBe(
      'Last synced 2 h ago. Not accepted by the server: 1 review',
    );
  });
});

it('describeKinds lists what there is, games first', () => {
  expect(describeKinds({ setting: 2, openingDrill: 1, review: 0, game: 1234 })).toBe(
    `${(1234).toLocaleString()} games · 1 practised opening line`,
  );
  expect(describeKinds({ setting: 2 })).toBe('');
});
