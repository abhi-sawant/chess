import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import '@fontsource-variable/onest';
import './index.css';
import { applyTheme } from './theme';
import { startSync } from './sync/scheduler';
import { startPwa } from './pwa/pwa';
import { startScoresFill } from './review/scoresFillClient';

// Vite's BASE_URL ends in '/'; the router wants it without (and '' at the root).
const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

// Earlier builds used hash URLs (/#/games). Move old bookmarks and shared links onto the real path.
if (location.hash.startsWith('#/')) {
  history.replaceState(null, '', `${basename}${location.hash.slice(1)}`);
}

applyTheme();
startSync();
startPwa();
startScoresFill();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
