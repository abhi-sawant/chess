import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { db, type OpeningDrill } from '../db/schema';

/** The time, renewed every minute and when the page is shown again, so lines come due while the app is open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => document.visibilityState === 'visible' && setNow(new Date());
    const h = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(h);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

/** Practised opening lines due for review: how many, and the one waiting longest. */
export function useDueDrills(): { count: number; first?: OpeningDrill } | undefined {
  const now = useNow();
  return useLiveQuery(async () => {
    // a line finished after the last tick may already be due again, so the query asks for the time itself
    const at = new Date(Math.max(now.getTime(), Date.now())).toISOString();
    const due = () => db.openingDrills.where('due').belowOrEqual(at);
    const [count, first] = await Promise.all([due().count(), due().first()]);
    return { count, first };
  }, [now]);
}
