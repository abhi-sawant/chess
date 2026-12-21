// Rewrites game facts written by an older version (db/gameFacts.ts refreshFacts), fills in the saved accuracies of
// older reviews (review/scoresFill.ts), then the review facts the Insights page reads
// (review/reviewFacts.ts), off the page's thread: scoring a review takes a few tens of milliseconds, and a big library
// has thousands.
import { refreshFacts } from '../db/gameFacts';
import { db } from '../db/schema';
import { fillReviewFacts } from './reviewFacts';
import { fillScores } from './scoresFill';

self.onmessage = () => {
  void refreshFacts(db)
    .catch(() => 0)
    .then(() => fillScores(db))
    .catch(() => 0)
    .then(async (filled) => filled + (await fillReviewFacts(db).catch(() => 0)))
    .then((filled) => self.postMessage(filled));
};
