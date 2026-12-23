import { describe, expect, it } from 'vitest';
import { dataMonthTicks, dateTicks, monthBarTicks, monthName } from './ticks';

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const labels = (t: { values: Date[]; format: (d: Date) => string }) => t.values.map(t.format);

describe('date axis', () => {
  it('never repeats a label, whatever the range and the width', () => {
    const to = day('2026-12-20');
    for (const days of [0, 1, 7, 30, 90, 119, 121, 200, 400, 1300, 4000, 12000])
      for (const width of [280, 520, 1100]) {
        const ls = labels(dateTicks(new Date(+to - days * 86_400_000), to, width));
        expect(new Set(ls).size, `${days} days at ${width}px: ${ls.join(', ')}`).toBe(ls.length);
        expect(ls.length).toBeGreaterThan(0);
        expect(ls.length).toBeLessThanOrEqual(Math.max(2, Math.floor(width / (days <= 120 ? 70 : 100))));
      }
  });

  it('labels days on a short range and months on a long one', () => {
    expect(labels(dateTicks(day('2026-11-20'), day('2026-12-20'), 520))).toEqual([
      '20 Nov',
      '25 Nov',
      '30 Nov',
      '5 Dec',
      '10 Dec',
      '15 Dec',
      '20 Dec',
    ]);
    expect(labels(dateTicks(day('2026-01-15'), day('2026-12-20'), 520))).toEqual([
      'Mar 2026',
      'May 2026',
      'Jul 2026',
      'Sep 2026',
      'Nov 2026',
    ]);
  });

  it('labels only months that have data', () => {
    const dates = ['2026-08-01', '2026-10-01', '2026-11-01', '2026-12-01'].map(day);
    const x = (d: Date) => (+d - +dates[0]) / 86_400_000;
    expect(labels(dataMonthTicks(dates, (d) => x(d) * 5))).toEqual(['Aug 2026', 'Oct 2026', 'Nov 2026', 'Dec 2026']);
    expect(labels(dataMonthTicks(dates, x))).toEqual(['Aug 2026', 'Oct 2026', 'Dec 2026']);
  });
});

describe('month bars', () => {
  it('labels a range without January or July', () => {
    expect(monthBarTicks(['2026-10', '2026-11', '2026-12'], 90).map((t) => t.label)).toEqual(['Oct', 'Nov', 'Dec']);
  });
  it('keeps January when there is no room for every month', () => {
    const months = Array.from(
      { length: 24 },
      (_, i) => `202${5 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`,
    );
    expect(monthBarTicks(months, 12).map((t) => t.label)).toEqual([
      '2025',
      'Apr',
      'Jul',
      'Oct',
      '2026',
      'Apr',
      'Jul',
      'Oct',
    ]);
    expect(monthBarTicks(months, 3).map((t) => t.label)).toEqual(['2025', '2026']);
  });
  it('writes a month out', () => expect(monthName('2026-10')).toBe('October 2026'));
});
