import type { OpeningInfo } from '../db/schema';

// Kept apart from detectOpening.ts, which pulls in the whole opening table: most pages only need the names.

export const UNCLASSIFIED: OpeningInfo = { eco: '', name: 'Unclassified', family: 'Unclassified', plies: 0 };

export function familyOf(name: string): string {
  const i = name.indexOf(':');
  return (i === -1 ? name : name.slice(0, i)).trim();
}
