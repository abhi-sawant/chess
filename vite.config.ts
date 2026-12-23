import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// Cross-origin isolation enables SharedArrayBuffer, needed by the multi-thread Stockfish build.
// All assets are same-origin, so require-corp is safe.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// The production policy, so that `npm run preview` shows its violations in the console too.
const policy = 'Content-Security-Policy-Report-Only';
const htaccess = readFileSync(new URL('./public/.htaccess', import.meta.url), 'utf8');
const csp = new RegExp(`Header always set ${policy} "([^"]+)"`).exec(htaccess)![1];

// package.json's version, shown in the sidebar (src/App.tsx)
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // The app asks before activating a new version (ui/PwaPrompt.tsx), so a reload never cuts a bulk review short.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['apple-touch-icon-180x180.png'],
      manifest: {
        id: './',
        name: 'Chess Stats',
        short_name: 'Chess Stats',
        description:
          'A private home for all your chess games: stats, openings, Stockfish reviews and puzzles. Your data stays on your device.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#F4F6F4',
        theme_color: '#F4F6F4',
        categories: ['games', 'education', 'sports'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // "Open with" in the file manager, for the installed app; src/pwa/launchFiles.ts takes the files
        file_handlers: [{ action: './import', accept: { 'application/vnd.chess-pgn': ['.pgn'] } }],
        shortcuts: [
          { name: 'To review', url: './games?review=todo', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Puzzles', url: './puzzles', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'Import games', url: './import', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // App shell and the two Lite engines (~3.6 MB), so the app opens and reviews games offline. Puzzle shards
        // (src/puzzles/source.ts) and the opt-in Full engine (src/engine/fetchEngine.ts) keep their own caches; only the
        // small script of the Full engine is here, or it would not start offline.
        // The plugin adds the manifest and its icons itself.
        globPatterns: ['**/*.{js,css,html,woff2,svg,ico}', 'engines/stockfish-19-lite*.wasm'],
        globIgnores: ['puzzles/**', 'engines/stockfish-19-single.wasm'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // Routes are real paths: serve the cached shell for them, but not for files (e.g. the engine licence).
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\.[a-z0-9]+$/i],
      },
    }),
  ],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: { headers: isolation },
  preview: { headers: { ...isolation, [policy]: csp } },
  worker: { format: 'es' },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
