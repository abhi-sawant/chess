import type { ReviewMethod } from '../types';
import { chesscomScorer } from './chesscom';
import { customScorer } from './custom';
import { lichessScorer } from './lichessReview';
import type { ReviewScorer } from './types';

export type { ReviewMethod };

export const REVIEW_METHODS: ReviewMethod[] = ['lichess', 'chesscom', 'custom'];

/** The default for the method new reviews are saved with (Settings can change it). */
export const DEFAULT_REVIEW_METHOD: ReviewMethod = 'lichess';

export const METHOD_INFO: Record<ReviewMethod, { label: string; short: string; description: string }> = {
  lichess: {
    label: 'Lichess',
    short: 'Lichess',
    description:
      "Lichess's own formulas: accuracy, inaccuracies, mistakes and blunders, average centipawn loss and phases. Only " +
      'the engine differs from lichess.org.',
  },
  chesscom: {
    label: 'Chess.com style',
    short: 'Chess.com',
    description:
      "Chess.com's move classes, from Best to Blunder, plus Great, Brilliant and Miss. Chess.com keeps its accuracy " +
      'formula secret, so it is fitted to real Chess.com accuracies: expect a few points of difference.',
  },
  custom: {
    label: 'Original',
    short: 'Original',
    description: "This app's first method. It judges small slips more harshly than the other two.",
  },
};

export const isReviewMethod = (x: unknown): x is ReviewMethod =>
  typeof x === 'string' && (REVIEW_METHODS as string[]).includes(x);

export const SCORERS: Record<ReviewMethod, ReviewScorer> = {
  lichess: lichessScorer,
  chesscom: chesscomScorer,
  custom: customScorer,
};

/** How a method shows an accuracy: lichess rounds to whole numbers, the others show one decimal. */
export function formatAccuracy(method: ReviewMethod, value: number): string {
  return method === 'lichess' ? String(Math.round(value)) : value.toFixed(1);
}
