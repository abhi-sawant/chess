import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Game } from '../db/schema';

/** The user's stored accuracy for a reviewed game. */
export default function GameAccuracy({ game }: { game: Game }) {
  const acc = useLiveQuery(
    async () => (await db.reviews.get(game.id))?.accuracy?.[game.myColor === 'black' ? 'black' : 'white'],
    [game.id, game.myColor],
  );
  return acc === undefined || !game.myColor ? <>–</> : <b className="font-semibold">{acc.toFixed(1)}</b>;
}
