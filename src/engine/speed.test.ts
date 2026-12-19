import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasPoolModes, reviewLimits, reviewPoolSize } from './reviewEngine';
import { knownSpeed, recordSpeed, reviewDuration } from './speed';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('review speed', () => {
  it('learns from runs and ignores very short ones', () => {
    expect(knownSpeed('lite', 16, 'balanced')).toBeUndefined();
    recordSpeed('lite', 16, 'balanced', 50, 50_000);
    expect(knownSpeed('lite', 16, 'balanced')).toBeUndefined();
    recordSpeed('lite', 16, 'balanced', 200, 60_000);
    expect(knownSpeed('lite', 16, 'balanced')).toEqual({ ms: 300, source: 'measured' });
    recordSpeed('lite', 16, 'balanced', 200, 100_000);
    expect(knownSpeed('lite', 16, 'balanced')?.ms).toBe(400);
  });

  it('carries a speed over to another depth of the same engine only', () => {
    recordSpeed('lite', 16, 'balanced', 200, 60_000);
    const deeper = knownSpeed('lite', 18, 'balanced');
    expect(deeper?.source).toBe('rough');
    expect(deeper!.ms).toBeGreaterThan(300);
    expect(knownSpeed('full', 16, 'balanced')).toBeUndefined();
  });

  it('keeps the two pool modes apart and carries a speed over between them', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 12, userAgent: 'Windows', maxTouchPoints: 0 });
    recordSpeed('lite', 16, 'balanced', 200, 60_000);
    const guess = knownSpeed('lite', 16, 'maximum');
    expect(guess?.source).toBe('rough');
    expect(guess!.ms).toBeGreaterThan(240);
    expect(guess!.ms).toBeLessThan(300);
    recordSpeed('lite', 16, 'maximum', 200, 50_000);
    expect(knownSpeed('lite', 16, 'maximum')).toEqual({ ms: 250, source: 'measured' });
    expect(knownSpeed('lite', 16, 'balanced')).toEqual({ ms: 300, source: 'measured' });
  });

  it('shares one speed when both modes run the same engines', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 4, userAgent: 'Windows', maxTouchPoints: 0 });
    recordSpeed('lite', 16, 'balanced', 200, 60_000);
    expect(knownSpeed('lite', 16, 'maximum')).toEqual({ ms: 300, source: 'measured' });
  });

  it('scales a Full speed saved with the old pool of 2 to the pool used now', () => {
    vi.stubGlobal('navigator', { hardwareConcurrency: 12, deviceMemory: 16, userAgent: 'Windows', maxTouchPoints: 0 });
    localStorage.setItem('chess-stats:review-speed', JSON.stringify({ 'full:16': { ms: 1000, n: 500 } }));
    const guess = knownSpeed('full', 16, 'balanced'); // 4 engines now
    expect(guess?.source).toBe('rough');
    expect(guess!.ms).toBeCloseTo(1000 / 2 ** 0.4);
    // a run with the new pool starts afresh instead of averaging with the old one
    recordSpeed('full', 16, 'balanced', 200, 100_000);
    expect(knownSpeed('full', 16, 'balanced')).toEqual({ ms: 500, source: 'measured' });
  });

  it('words durations, as a range when only roughly known', () => {
    expect(reviewDuration(20, 'measured')).toBe('under a minute');
    expect(reviewDuration(600, 'measured')).toBe('about 10 minutes');
    expect(reviewDuration(600, 'rough')).toBe('7 to 15 minutes');
    expect(reviewDuration(60, 'rough')).toBe('up to 2 minutes');
  });
});

describe('review engine settings', () => {
  const device = (hardwareConcurrency: number, userAgent = 'Windows', deviceMemory?: number) =>
    vi.stubGlobal('navigator', { hardwareConcurrency, userAgent, maxTouchPoints: 0, deviceMemory });

  it('sizes the pool to the device', () => {
    device(12);
    expect([
      reviewPoolSize('lite', 'balanced'),
      reviewPoolSize('full', 'balanced'),
      reviewPoolSize('lite-mt', 'balanced'),
    ]).toEqual([8, 2, 1]);
    device(8);
    expect(reviewPoolSize('lite', 'balanced')).toBe(6);
    device(4);
    expect(reviewPoolSize('lite', 'balanced')).toBe(3);
    device(1);
    expect(reviewPoolSize('lite', 'balanced')).toBe(1);
    device(8, 'Linux; Android 16');
    expect(reviewPoolSize('lite', 'balanced')).toBe(4);
  });

  it('uses all cores but one in maximum mode, on phones too', () => {
    const max = () => reviewPoolSize('lite', 'maximum');
    device(12);
    expect([max(), reviewPoolSize('full', 'maximum'), reviewPoolSize('lite-mt', 'maximum')]).toEqual([11, 2, 1]);
    expect([hasPoolModes('lite'), hasPoolModes('full'), hasPoolModes('lite-mt')]).toEqual([true, false, false]);
    device(8, 'Linux; Android 16');
    expect(max()).toBe(7);
    device(64);
    expect(max()).toBe(16);
    device(4);
    expect(max()).toBe(3);
    expect(hasPoolModes('lite')).toBe(false);
    device(1);
    expect(max()).toBe(1);
  });

  it('sizes the Full pool by memory and physical cores', () => {
    const full = () => [reviewPoolSize('full', 'maximum'), reviewPoolSize('full', 'balanced')];
    device(12); // no memory figure (Firefox, Safari): as before
    expect(full()).toEqual([2, 2]);
    expect(hasPoolModes('full')).toBe(false);
    device(12, 'Windows', 16);
    expect(full()).toEqual([6, 4]);
    expect(hasPoolModes('full')).toBe(true);
    device(32, 'Windows', 32);
    expect(full()).toEqual([8, 4]);
    device(12, 'Windows', 8); // a quarter of 8 GB holds 5 engines
    expect(full()).toEqual([5, 4]);
    device(12, 'Windows', 4);
    expect(full()).toEqual([2, 2]);
    device(8, 'Windows', 2);
    expect(full()).toEqual([1, 1]);
    device(4, 'Windows', 16);
    expect(full()).toEqual([2, 2]);
    device(8, 'Linux; Android 16', 12); // phones kill tabs far below their memory
    expect(full()).toEqual([2, 2]);
  });

  it('limits nodes except for the multi-thread build', () => {
    expect(reviewLimits('lite', 16).nodes).toBe(1_000_000);
    expect(reviewLimits('lite-mt', 16).nodes).toBeUndefined();
  });
});
