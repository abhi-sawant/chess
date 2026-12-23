import * as d3 from 'd3';

/** Axis labels: which ones fit, and what they say. Dates are plain calendar days, kept as UTC midnights. */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Room for a label with a year ("Nov 2026"), px. */
const LABEL = 60;
/** Ranges up to this many days are labelled by day: month names would repeat, or be too few to read a date from. */
const DAY_RANGE = 120;
const DAY = 86_400_000;
const STEPS = [1, 2, 3, 4, 6, 12, 24, 60, 120, 240];

export interface DateTicks {
  values: Date[];
  format: (d: Date) => string;
}

/** Labels for a date axis from `from` to `to`, `width` px wide: days on a short range, months or years on a long one. */
export function dateTicks(from: Date, to: Date, width: number): DateTicks {
  const days = Math.round((+to - +from) / DAY);
  if (days <= DAY_RANGE) {
    const fit = Math.max(2, Math.floor(width / 70));
    const step = Math.max(1, Math.ceil(days / (fit - 1)));
    return { values: d3.utcDay.range(from, new Date(+to + 1), step), format: d3.utcFormat('%-d %b') };
  }
  const max = Math.max(2, Math.floor(width / 100));
  for (const step of STEPS) {
    const every = step < 12 ? d3.utcMonth.every(step) : d3.utcYear.every(step / 12);
    const values = every?.range(every.ceil(from), new Date(+to + 1)) ?? [];
    if (values.length <= max || step === STEPS.at(-1))
      return { values, format: d3.utcFormat(step < 12 ? '%b %Y' : '%Y') };
  }
  return { values: [], format: d3.utcFormat('%Y') };
}

/** The data's own months to label (YYYY-MM-01 dates plotted by `x`), the newest always, as many as fit. */
export function dataMonthTicks(dates: Date[], x: (d: Date) => number): DateTicks {
  const values: Date[] = [];
  for (const d of [...dates].sort((a, b) => +b - +a))
    if (!values.length || x(values[0]) - x(d) >= LABEL) values.unshift(d);
  return { values, format: d3.utcFormat('%b %Y') };
}

/** Which months (YYYY-MM, one bar each, `step` px apart) of a bar chart get a label. January shows as the year. */
export function monthBarTicks(months: string[], step: number): { month: string; label: string }[] {
  const every = STEPS.find((s) => s * step >= 36) ?? STEPS.at(-1)!;
  return months
    .filter((m) => (Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1) % every === 0)
    .map((m) => ({ month: m, label: m.endsWith('-01') ? m.slice(0, 4) : MONTHS[Number(m.slice(5)) - 1] }));
}

/** "October 2026" for YYYY-MM. */
export const monthName = (month: string) => d3.utcFormat('%B %Y')(new Date(`${month}-01T00:00:00Z`));
