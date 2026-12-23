export interface ThinkTotals {
  /** average seconds per move */
  average: number;
  /** seconds of the longest think, and the ply it was at */
  longest: number;
  ply: number;
}

/** Average and longest think of one side (White moves at even indexes); undefined without clock times. */
export function thinkTotals(spent: (number | undefined)[], side: 'w' | 'b'): ThinkTotals | undefined {
  let n = 0;
  let sum = 0;
  let longest = -1;
  let ply = 0;
  spent.forEach((s, i) => {
    if (s === undefined || (i % 2 === 0) !== (side === 'w')) return;
    n++;
    sum += s;
    if (s > longest) {
      longest = s;
      ply = i + 1;
    }
  });
  return n ? { average: sum / n, longest, ply } : undefined;
}

const MARKS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200, 86_400, 259_200];

/** The round time that is marked on the chart: the largest one that is well inside the bars. */
export const timeMark = (max: number) => [...MARKS].reverse().find((m) => m <= max * 0.75);
