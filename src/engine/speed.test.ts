import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultPoolSize, reviewLimits } from './reviewEngine';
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
    expect(knownSpeed('lite', 16)).toBeUndefined();
    recordSpeed('lite', 16, 50, 50_000);
    expect(knownSpeed('lite', 16)).toBeUndefined();
    recordSpeed('lite', 16, 200, 60_000);
    expect(knownSpeed('lite', 16)).toEqual({ ms: 300, source: 'measured' });
    recordSpeed('lite', 16, 200, 100_000);
    expect(knownSpeed('lite', 16)?.ms).toBe(400);
  });

  it('carries a speed over to another depth of the same engine only', () => {
    recordSpeed('lite', 16, 200, 60_000);
    const deeper = knownSpeed('lite', 18);
    expect(deeper?.source).toBe('rough');
    expect(deeper!.ms).toBeGreaterThan(300);
    expect(knownSpeed('full', 16)).toBeUndefined();
  });

  it('words durations, as a range when only roughly known', () => {
    expect(reviewDuration(20, 'measured')).toBe('under a minute');
    expect(reviewDuration(600, 'measured')).toBe('about 10 minutes');
    expect(reviewDuration(600, 'rough')).toBe('7 to 15 minutes');
    expect(reviewDuration(60, 'rough')).toBe('up to 2 minutes');
  });
});

describe('review engine settings', () => {
  const device = (hardwareConcurrency: number, userAgent = 'Windows') =>
    vi.stubGlobal('navigator', { hardwareConcurrency, userAgent, maxTouchPoints: 0 });

  it('sizes the pool to the device', () => {
    device(12);
    expect([defaultPoolSize('lite'), defaultPoolSize('full'), defaultPoolSize('lite-mt')]).toEqual([8, 2, 1]);
    device(8);
    expect(defaultPoolSize('lite')).toBe(6);
    device(4);
    expect(defaultPoolSize('lite')).toBe(3);
    device(1);
    expect(defaultPoolSize('lite')).toBe(1);
    device(8, 'Linux; Android 16');
    expect(defaultPoolSize('lite')).toBe(4);
  });

  it('limits nodes except for the multi-thread build', () => {
    expect(reviewLimits('lite', 16).nodes).toBe(1_000_000);
    expect(reviewLimits('lite-mt', 16).nodes).toBeUndefined();
  });
});
