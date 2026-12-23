import type { InsightGame } from '../../stats/insights';

/** Your games in the period before the one in view, by the same filters (`previousPeriod`). */
export interface Before {
  period: { from: string; to: string };
  games: InsightGame[];
}
