import { useState } from 'react';
import { useBulkReview } from '../review/bulkReview';
import { CHANGELOG_URL, applyUpdate, promptInstall, requestPersistentStorage, usePwa } from '../pwa/pwa';
import DiagnosticsRows from './DiagnosticsRows';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

/** Settings card: install as an app, offline support and protection of local data from browser eviction. */
export default function InstallCard() {
  const pwa = usePwa();
  const [denied, setDenied] = useState(false);
  const update = pwa.needRefresh || pwa.updated;
  const reviewing = useBulkReview().status !== 'idle';
  const online = typeof navigator === 'undefined' || navigator.onLine;

  return (
    <Card id="app">
      <h2>App</h2>
      <div className="setting">
        <div>
          <b>{update ? 'Update available' : `Version ${__APP_VERSION__}`}</b>
          <small>
            {update &&
              (reviewing
                ? 'Reloading stops the bulk review in progress. '
                : `You have version ${__APP_VERSION__}. Reload to get the new one. `)}
            <a href={CHANGELOG_URL} target="_blank" rel="noreferrer">
              What's new
            </a>
          </small>
        </div>
        {update && <Button onClick={() => void applyUpdate()}>Reload</Button>}
      </div>
      <div className="setting">
        <div>
          <b>Install</b>
          <small>
            {pwa.installed
              ? 'Installed. Chess Stats opens in its own window and from your home screen or app list. On a computer, .pgn files can be opened with it.'
              : pwa.canInstall
                ? 'Open Chess Stats in its own window, from your dock, Start menu or home screen.'
                : pwa.iosManual
                  ? 'In Safari, tap Share, then Add to Home Screen.'
                  : "Use your browser's Install app option, in the address bar or the menu."}
          </small>
        </div>
        {pwa.canInstall && <Button onClick={() => void promptInstall()}>Install app</Button>}
      </div>
      <div className="setting">
        <div>
          <b>Offline</b>
          <small>
            The app and the Lite engines are saved on this device, so games, stats and reviews work without a
            connection. Puzzles you have played and the Full engine, once downloaded, work offline too.
            {!online && ' You are offline now.'}
          </small>
        </div>
      </div>
      <div className="setting">
        <div>
          <b>Keep data on this device</b>
          <small>
            {pwa.persisted === true
              ? 'On. The browser will not clear your games to free up space.'
              : pwa.persisted === false
                ? denied
                  ? 'The browser declined. Installing the app, or a backup, keeps your games safe.'
                  : 'Off. When the device runs low on space, the browser may clear site data, including your games.'
                : 'Not supported by this browser. Keep a backup of your games.'}
          </small>
        </div>
        {pwa.persisted === false && !denied && (
          <Button variant="outline" onClick={() => void requestPersistentStorage().then((ok) => setDenied(!ok))}>
            Turn on
          </Button>
        )}
      </div>
      <DiagnosticsRows />
    </Card>
  );
}
