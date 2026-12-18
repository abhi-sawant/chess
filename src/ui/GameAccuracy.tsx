import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Game } from '../db/schema';
import { loadPrefs } from '../engine/prefs';
import { formatAccuracy, METHOD_INFO } from '../review/methods';
import { savedAccuracy } from '../review/types';

/** The user's saved accuracy for a reviewed game, by the default method from Settings. */
export default function GameAccuracy({ game }: { game: Game }) {
  const method = loadPrefs().method;
  const acc = useLiveQuery(async () => {
    const stored = await db.reviews.get(game.id);
    return stored && savedAccuracy(stored, method)?.[game.myColor === 'black' ? 'black' : 'white'];
  }, [game.id, game.myColor, method]);
  if (acc === undefined || !game.myColor) return <>–</>;
  return (
    <b className="font-semibold" title={`${METHOD_INFO[method].label} method`}>
      {formatAccuracy(method, acc)}
    </b>
  );
}
