// Fills in the saved accuracies of older reviews (review/scoresFill.ts) off the page's thread: scoring a review takes
// a few tens of milliseconds, and a big library has thousands.
import { db } from '../db/schema';
import { fillScores } from './scoresFill';

self.onmessage = () => {
  void fillScores(db)
    .catch(() => 0)
    .then((filled) => self.postMessage(filled));
};
