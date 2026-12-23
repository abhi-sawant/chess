import { Link } from 'react-router-dom';
import {
  AUTO_REVIEW_MAX,
  saveNewGamesPrefs,
  useNewGamesPrefs,
  useSyncedAccounts,
  type SyncedAccount,
} from '../import/newGames';
import { useUiPrefs } from '../review/uiPrefs';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';

/** Settings: what may happen without being asked each time. Both are off until they are turned on here. */
export default function NewGamesCard() {
  const prefs = useNewGamesPrefs();
  const accounts = useSyncedAccounts();
  const [{ lichessToken }] = useUiPrefs();
  const names = (platform: SyncedAccount['platform']) =>
    accounts?.filter((a) => a.platform === platform).map((a) => a.name) ?? [];
  const [chesscom, lichess] = [names('chesscom'), names('lichess')];
  const who = (list: string[]) => (list.length ? ` (${list.join(', ')})` : '');
  return (
    <Card>
      <h2>New games</h2>
      <div className="grid gap-2">
        <label className="flex flex-nowrap items-start gap-2.5">
          <Checkbox
            checked={prefs.onOpen}
            aria-describedby="new-games-sends"
            onCheckedChange={(v) => saveNewGamesPrefs({ onOpen: v === true })}
          />{' '}
          Check for new games when the app opens
        </label>
        <p id="new-games-sends" className="text-sm text-muted-foreground">
          Sends your Chess.com username{who(chesscom)} to api.chess.com, and your Lichess username{who(lichess)} and API
          token to lichess.org. At most once every 30 minutes, and only for your accounts that you have synced in this
          browser before.
          {accounts?.length === 0 && (
            <>
              {' '}
              There are none yet: <Link to="/import">sync one first</Link>.
            </>
          )}
          {lichess.length > 0 && !lichessToken && (
            <>
              {' '}
              Lichess is left out until you <Link to="/import">add an API token</Link>.
            </>
          )}
        </p>
        <label className="mt-1.5 flex flex-nowrap items-start gap-2.5">
          <Checkbox
            checked={prefs.review}
            aria-describedby="new-games-review"
            onCheckedChange={(v) => saveNewGamesPrefs({ review: v === true })}
          />{' '}
          Review new games after every sync
        </label>
        <p id="new-games-review" className="text-sm text-muted-foreground">
          Runs on this device at the Balanced speed, for the newest {AUTO_REVIEW_MAX} of your new games at most. It
          doesn't start while another tab is running a review.
        </p>
      </div>
    </Card>
  );
}
