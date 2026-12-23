// Keeps the position index in step with the games and answers questions about it (answers.ts), off the page's thread.
import { db } from '../db/schema';
import { createAnswers, type PositionCall } from './answers';

const answer = createAnswers(db);

self.onmessage = (e: MessageEvent<PositionCall & { n: number }>) => {
  const { n, ...call } = e.data;
  answer(call).then(
    (result) => self.postMessage({ n, result }),
    (error: unknown) => self.postMessage({ n, error: error instanceof Error ? error.message : String(error) }),
  );
};
