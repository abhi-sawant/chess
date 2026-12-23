import { WorkerMissing } from '../client';

/** A script that a newer version of the app replaced doesn't come back without a reload. */
export const needsReload = (error: unknown) => error instanceof WorkerMissing && navigator.onLine;

export const loadProblem = (error: unknown, otherwise: string) =>
  needsReload(error) ? 'The app has been updated since this tab was opened. Reload the page to go on.' : otherwise;
