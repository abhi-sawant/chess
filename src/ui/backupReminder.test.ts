import { describe, expect, it } from 'vitest';
import { needsBackup } from './backupReminder';

const now = Date.parse('2026-12-23T12:00:00Z');
const ago = (days: number) => new Date(now - days * 86_400_000).toISOString();
const o = { games: 100, signedIn: false, now };

describe('needsBackup', () => {
  it('asks when games were never exported', () => {
    expect(needsBackup({}, o)).toBe(true);
  });
  it('stays quiet with no games or while signed in', () => {
    expect(needsBackup({}, { ...o, games: 0 })).toBe(false);
    expect(needsBackup({}, { ...o, signedIn: true })).toBe(false);
  });
  it('asks again only when the export is old and games were added since', () => {
    expect(needsBackup({ exportedAt: ago(5), games: 50 }, o)).toBe(false);
    expect(needsBackup({ exportedAt: ago(40), games: 100 }, o)).toBe(false);
    expect(needsBackup({ exportedAt: ago(40), games: 50 }, o)).toBe(true);
  });
  it('stays away for a while after being dismissed', () => {
    expect(needsBackup({ dismissedAt: ago(5) }, o)).toBe(false);
    expect(needsBackup({ dismissedAt: ago(40) }, o)).toBe(true);
  });
});
