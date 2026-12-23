import { describe, expect, it } from 'vitest';
import type { Usage } from './api';
import {
  downloadChars,
  downloadFraction,
  estimateSeconds,
  formatDuration,
  formatSize,
  itemCount,
  remainingSeconds,
} from './eta';

const MB = 1048576;
const usage: Usage = { kinds: { game: 2433, review: 2433, setting: 1 }, bytes: 18 * MB };

describe('first sync estimates', () => {
  it('counts items and sizes the base64 download', () => {
    expect(itemCount(usage)).toBe(4867);
    expect(downloadChars(usage)).toBe(Math.round((18 * MB * 4) / 3));
  });

  it('grows with size and shrinks with a faster connection', () => {
    const slow = estimateSeconds(usage, 2);
    const fast = estimateSeconds(usage, 50);
    expect(slow).toBeGreaterThan(fast);
    // 24 MB over 2 Mbps is ~100 s of transfer alone
    expect(slow).toBeGreaterThan(100);
    expect(estimateSeconds({ kinds: {}, bytes: 0 }, 10)).toBeLessThan(1);
  });

  it('measures progress by data, not item count', () => {
    const half = downloadChars(usage) / 2;
    expect(downloadFraction(usage, { phase: 'pull', done: 4000, total: 4867, chars: half })).toBeCloseTo(0.5);
    expect(downloadFraction(usage, { phase: 'push', done: 0 })).toBe(1);
    expect(downloadFraction(usage, undefined)).toBe(0);
  });

  it('switches from the estimate to the measured rate', () => {
    const early = remainingSeconds(usage, undefined, 1000, 10);
    expect(early).toBeCloseTo(estimateSeconds(usage, 10) - 1);
    // a quarter done after 10 s: 30 s to go
    const p = { phase: 'pull' as const, done: 1000, chars: downloadChars(usage) / 4 };
    expect(remainingSeconds(usage, p, 10_000, 10)).toBeCloseTo(30);
  });

  it('measures only the present attempt of a download that was interrupted', () => {
    const all = downloadChars(usage);
    // half was here already; another quarter took 10 s, so the last quarter takes 10 s too
    const p = { phase: 'pull' as const, done: 3000, chars: all * 0.75 };
    expect(remainingSeconds(usage, p, 10_000, 10, all / 2)).toBeCloseTo(10);
    expect(remainingSeconds(usage, { ...p, chars: all / 2 }, 1000, 10, all / 2)).toBeCloseTo(
      estimateSeconds(usage, 10) / 2 - 1,
    );
  });

  it('formats durations and sizes', () => {
    expect(formatDuration(4)).toBe('a few seconds');
    expect(formatDuration(37)).toBe('about 35 s');
    expect(formatDuration(150)).toBe('about 3 min');
    expect(formatDuration(4200)).toBe('about 1 h 10 min');
    expect(formatSize(0.5 * MB)).toBe('under 1 MB');
    expect(formatSize(3.64 * MB)).toBe('3.6 MB');
    expect(formatSize(24.4 * MB)).toBe('24 MB');
  });
});
