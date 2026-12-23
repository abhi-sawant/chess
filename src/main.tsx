import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import ErrorBoundary from './ui/ErrorBoundary';
import { startErrorLog } from './errorLog';
import StorageBlocked from './ui/StorageBlocked';
import { trimSlash } from './startUrl';
import { storageBlocked } from './storage';
import '@fontsource-variable/onest';
import './index.css';
import { applyTheme } from './theme';
import { startSync } from './sync/scheduler';
import { startPwa } from './pwa/pwa';
import { startNewGames } from './import/newGames';
import { applyBoardLook } from './review/uiPrefs';
import { startPositionIndex } from './positions/client';
import { startScoresFill } from './review/scoresFillClient';

// Vite's BASE_URL ends in '/'; the router wants it without (and '' at the root).
const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

// Earlier builds used hash URLs (/#/games). Move old bookmarks and shared links onto the real path.
if (location.hash.startsWith('#/')) {
  history.replaceState(null, '', `${basename}${location.hash.slice(1)}`);
}

// The host may send /puzzles to /puzzles/ (there is a folder of that name); the app's own paths have no final slash.
const path = trimSlash(location.pathname, import.meta.env.BASE_URL);
if (path !== location.pathname) {
  history.replaceState(history.state, '', location.origin + path + location.search + location.hash);
}

startErrorLog();
applyTheme();
applyBoardLook();
const blocked = storageBlocked();
if (!blocked) {
  startSync();
  startPwa();
  startScoresFill();
  startPositionIndex();
  startNewGames();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary level="app">
      {blocked ? (
        <StorageBlocked />
      ) : (
        <BrowserRouter basename={basename}>
          <App />
        </BrowserRouter>
      )}
    </ErrorBoundary>
  </StrictMode>,
);
